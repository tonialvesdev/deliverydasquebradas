import { closeSync, createReadStream, createWriteStream, openSync, readSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip, createGzip } from 'node:zlib';
import type { RecordRow } from './records';

/**
 * Cópia de segurança em formato lógico (`.json.gz`): usada pelo servidor com
 * Postgres, onde não existe um arquivo de banco para copiar. É um texto JSON por
 * linha, compactado com gzip, que qualquer programa consegue abrir:
 *
 *   {"formato":"deliverydq-exportacao","versao":1,"origem":"postgres","criadaEm":"…"}
 *   {"c":"orders","p":0,"d":{…documento…}}
 *   …
 *   {"fim":true,"registros":1234,"colecoes":15}
 *
 * A última linha confere a quantidade: arquivo cortado no meio (download
 * interrompido, disco cheio) é recusado em vez de restaurar só uma parte.
 * O SQLite também restaura este formato, então dá para levar os dados de um
 * servidor com Postgres de volta para um com SQLite.
 */

export const LOGICAL_BACKUP_EXTENSION = '.json.gz';
const FORMAT = 'deliverydq-exportacao';
const VERSION = 1;
/** Maior linha aceita (um documento): fotos do cardápio em data URL cabem com folga. */
const MAX_LINE_LENGTH = 256 * 1024 * 1024;

export type BackupSummary = { records: number; collections: number };

/** Arquivo recusado para restauração; a mensagem é para o usuário. */
export class InvalidBackupError extends Error {}

export const notABackup = () => new InvalidBackupError('O arquivo não é uma cópia de segurança do Delivery das Quebradas.');
export const damagedBackup = () => new InvalidBackupError('A cópia de segurança está danificada e não pode ser usada.');

const GZIP_MAGIC = [0x1f, 0x8b];
const SQLITE_HEADER = 'SQLite format 3\0';

/** Primeiros bytes do arquivo, para saber o formato sem confiar na extensão. */
function readHeader(file: string, length: number) {
  const header = Buffer.alloc(length);
  const handle = openSync(file, 'r');
  try {
    readSync(handle, header, 0, length, 0);
  } finally {
    closeSync(handle);
  }
  return header;
}

export const isLogicalBackupFile = (file: string) => {
  const header = readHeader(file, 2);
  return header[0] === GZIP_MAGIC[0] && header[1] === GZIP_MAGIC[1];
};

export const isSqliteFile = (file: string) =>
  readHeader(file, SQLITE_HEADER.length).toString('latin1') === SQLITE_HEADER;

/**
 * Grava as linhas em `target` (o arquivo não pode existir). `rows` precisa vir
 * agrupado por coleção e na ordem das posições, como sai de `ORDER BY collection, position`.
 * Se algo falhar, o arquivo incompleto é apagado.
 */
export async function writeLogicalBackup(
  target: string,
  rows: AsyncIterable<RecordRow>,
  origin: 'sqlite' | 'postgres',
  now = new Date()
): Promise<BackupSummary> {
  // Abre antes de tudo: se o arquivo já existe, falha aqui sem apagar o que estava lá.
  const output = createWriteStream(target, { flags: 'wx' });
  await once(output, 'open');
  const gzip = createGzip();
  const finished = pipeline(gzip, output);
  // Sem isto, um erro de gravação antes do `await finished` derrubaria o processo.
  finished.catch(() => undefined);
  const write = async (line: string) => {
    if (!gzip.write(`${line}\n`)) await Promise.race([once(gzip, 'drain'), finished]);
  };
  try {
    await write(JSON.stringify({ formato: FORMAT, versao: VERSION, origem: origin, criadaEm: now.toISOString() }));
    let records = 0;
    const collections = new Set<string>();
    for await (const row of rows) {
      // `data` já é JSON válido (veio do JSON.stringify): entra como está, sem reprocessar.
      await write(`{"c":${JSON.stringify(row.collection)},"p":${row.position},"d":${row.data}}`);
      records++;
      collections.add(row.collection);
    }
    const summary = { records, collections: collections.size };
    await write(JSON.stringify({ fim: true, registros: summary.records, colecoes: summary.collections }));
    gzip.end();
    await finished;
    return summary;
  } catch (error) {
    gzip.destroy();
    await finished.catch(() => undefined);
    rmSync(target, { force: true });
    throw error;
  }
}

/** Linhas do arquivo descompactado, uma por vez (o arquivo pode ter centenas de MB). */
async function* readLines(file: string): AsyncGenerator<string> {
  const input = createReadStream(file);
  const gunzip = createGunzip();
  input.on('error', (error) => gunzip.destroy(error));
  input.pipe(gunzip);
  const decoder = new StringDecoder('utf8');
  let pending: string[] = [];
  let pendingLength = 0;
  try {
    for await (const chunk of gunzip as AsyncIterable<Buffer>) {
      const text = decoder.write(chunk);
      let start = 0;
      let end: number;
      while ((end = text.indexOf('\n', start)) >= 0) {
        pending.push(text.slice(start, end));
        yield pending.join('');
        pending = [];
        pendingLength = 0;
        start = end + 1;
      }
      pending.push(text.slice(start));
      pendingLength += text.length - start;
      if (pendingLength > MAX_LINE_LENGTH) throw damagedBackup();
    }
  } finally {
    input.destroy();
    gunzip.destroy();
  }
  const last = pending.join('') + decoder.end();
  if (last) yield last;
}

function parseLine(line: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw damagedBackup();
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw damagedBackup();
  return value as Record<string, unknown>;
}

/**
 * Lê e valida o arquivo, devolvendo os documentos na ordem. Qualquer problema
 * (não é cópia do Delivery das Quebradas, gzip corrompido, posições fora de ordem, arquivo
 * cortado) lança InvalidBackupError — inclusive depois de já ter devolvido linhas,
 * por isso quem restaura precisa estar dentro de uma transação.
 */
export async function* readLogicalBackup(file: string): AsyncGenerator<RecordRow> {
  if (!isLogicalBackupFile(file)) throw notABackup();
  let header = true;
  let trailer: Record<string, unknown> | undefined;
  let records = 0;
  const done = new Set<string>();
  let current: string | undefined;
  let next = 0;
  try {
    for await (const line of readLines(file)) {
      if (trailer) {
        if (line.trim()) throw damagedBackup();
        continue;
      }
      const value = parseLine(line);
      if (header) {
        header = false;
        if (value.formato !== FORMAT) throw notABackup();
        if (typeof value.versao !== 'number' || value.versao > VERSION)
          throw new InvalidBackupError(
            'Esta cópia foi feita por uma versão mais nova do Delivery das Quebradas. Atualize o sistema antes de restaurar.'
          );
        continue;
      }
      if (value.fim === true) {
        trailer = value;
        continue;
      }
      const { c: collection, p: position } = value;
      if (
        typeof collection !== 'string' ||
        !collection ||
        !('d' in value) ||
        position !== (collection === current ? next : 0)
      )
        throw damagedBackup();
      if (collection !== current) {
        // Cada coleção vem num bloco só: voltar a uma coleção já vista é sinal de arquivo adulterado.
        if (done.has(collection)) throw damagedBackup();
        if (current !== undefined) done.add(current);
        current = collection;
        next = 0;
      }
      next++;
      records++;
      yield { collection, position: position as number, data: JSON.stringify(value.d) };
    }
  } catch (error) {
    throw error instanceof InvalidBackupError ? error : damagedBackup();
  }
  if (header) throw notABackup();
  if (current !== undefined) done.add(current);
  if (!trailer || trailer.registros !== records || trailer.colecoes !== done.size) throw damagedBackup();
}

/** Confere o arquivo inteiro sem gravar nada. */
export async function inspectLogicalBackup(file: string): Promise<BackupSummary> {
  let records = 0;
  const collections = new Set<string>();
  for await (const row of readLogicalBackup(file)) {
    records++;
    collections.add(row.collection);
  }
  return { records, collections: collections.size };
}
