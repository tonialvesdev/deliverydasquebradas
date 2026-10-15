import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Diretório das coleções. `MAISPEDIDO_DATA_DIR` permite apontar para outro lugar
 * (testes, ambientes isolados) sem mexer no código. É lido a cada chamada para
 * que a configuração valha mesmo depois do módulo carregado.
 */
const defaultDataDirectory = path.resolve(process.cwd(), 'data');
const dataDirectory = () => path.resolve(process.env.MAISPEDIDO_DATA_DIR || defaultDataDirectory);
const filePath = (name: string) => path.join(dataDirectory(), `${name}.json`);

/** Diretório padrão (sem MAISPEDIDO_DATA_DIR), usado por seeds versionados. */
export const defaultDataDirectoryPath = defaultDataDirectory;

/** Diretório em uso, exposto para diagnóstico e testes. */
export const dataDirectoryPath = dataDirectory;

const isNotFound = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * Serializa leitura/escrita por arquivo.
 * Sem isso, duas requisições simultâneas leem o mesmo conteúdo e a última
 * gravação apaga a alteração da outra.
 */
const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(file: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(file) ?? Promise.resolve();
  const run = previous.then(task, task);
  queues.set(
    file,
    run.catch(() => undefined)
  );
  return run;
}

/**
 * Lê a coleção do disco. Arquivo ausente significa coleção vazia; arquivo
 * corrompido falha de forma explícita em vez de virar uma lista vazia silenciosa.
 */
async function readFileCollection<T>(name: string): Promise<T[]> {
  try {
    const raw = await fs.readFile(filePath(name), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error(`A coleção "${name}" não contém uma lista.`);
    return parsed as T[];
  } catch (error) {
    if (isNotFound(error)) return [];
    throw new Error(`Falha ao ler ${name}.json: ${(error as Error).message}`);
  }
}

/** Contador para o nome do arquivo temporário: duas gravações no mesmo milissegundo não podem colidir. */
let temporaryCounter = 0;

/**
 * Grava a coleção de forma atômica: escreve num arquivo temporário e o renomeia.
 * Se o processo morrer no meio, o arquivo original continua íntegro.
 */
async function writeFileCollection<T>(name: string, data: T[]): Promise<void> {
  await fs.mkdir(dataDirectory(), { recursive: true });
  const target = filePath(name);
  temporaryCounter += 1;
  const temporary = `${target}.${process.pid}.${Date.now()}.${temporaryCounter}.tmp`;

  try {
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), 'utf8');
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw new Error(`Falha ao gravar ${name}.json: ${(error as Error).message}`);
  }

  // A partir daqui o temporário está completo: só falta publicá-lo. Nunca
  // relançamos falha de rename sem remover o temporário, senão a fila deste
  // arquivo travaria para sempre.
  try {
    await fs.rename(temporary, target);
  } catch {
    try {
      await fs.rm(target, { force: true });
      await fs.rename(temporary, target);
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => undefined);
      throw new Error(`Falha ao publicar ${name}.json: ${(error as Error).message}`);
    }
  }
}

export function readCollection<T>(name: string): Promise<T[]> {
  return enqueue(name, () => readFileCollection<T>(name));
}

export function writeCollection<T>(name: string, data: T[]): Promise<void> {
  return enqueue(name, () => writeFileCollection<T>(name, data));
}

export async function findOne<T extends { id: string }>(name: string, id: string) {
  return (await readCollection<T>(name)).find((item) => item.id === id);
}

/**
 * Lê, altera e grava numa única seção crítica da fila.
 * Ler e gravar em chamadas separadas não basta: duas requisições simultâneas leem
 * o mesmo conteúdo e uma das alterações se perde. Aqui a decisão de "o que gravar"
 * acontece dentro da seção crítica — e as funções internas são as versões SEM fila,
 * porque reentrar na mesma fila causaria deadlock.
 *
 * `mutate` devolve o item a gravar, ou null para não alterar nada.
 */
export function mutateCollection<T extends { id: string }, R>(
  name: string,
  mutate: (items: T[]) => { items: T[]; result: R } | null
): Promise<R | null> {
  return enqueue(name, async () => {
    const items = await readFileCollection<T>(name);
    const outcome = mutate(items);
    if (!outcome) return null;
    await writeFileCollection<T>(name, outcome.items);
    return outcome.result;
  });
}
