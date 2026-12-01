import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return import('./errorReports');
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-erros-'));
  process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
});

afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originalDataDir;
});

describe('registro de erros', () => {
  it('junta erros iguais num registro só e conta as repetições', async () => {
    const { recordError, listErrorReports } = await carregar();
    const stack = 'TypeError: x is undefined\n    at total (/assets/index-abc.js:10:5)';
    expect(
      (await recordError({ source: 'client', message: 'x is undefined', stack }, new Date('2026-10-01T10:00:00Z')))
        ?.isNew
    ).toBe(true);
    // Mesma linha da pilha em outra coluna/versão: continua sendo o mesmo erro.
    const repetido = await recordError(
      { source: 'client', message: 'x is undefined', stack: stack.replace('10:5', '12:9') },
      new Date('2026-10-01T11:00:00Z')
    );
    expect(repetido).toMatchObject({
      isNew: false,
      report: { count: 2, firstSeenAt: '2026-10-01T10:00:00.000Z', lastSeenAt: '2026-10-01T11:00:00.000Z' }
    });
    await recordError({ source: 'server', message: 'x is undefined', stack });
    expect(await listErrorReports()).toHaveLength(2);
  });

  it('números diferentes na mensagem (ids, valores) não criam registros novos', async () => {
    const { errorFingerprint } = await carregar();
    expect(errorFingerprint({ source: 'server', message: 'Pedido 123 não encontrado' })).toBe(
      errorFingerprint({ source: 'server', message: 'Pedido 98 não encontrado' })
    );
    expect(errorFingerprint({ source: 'server', message: 'Pedido 1', origin: 'Loja A' })).not.toBe(
      errorFingerprint({ source: 'server', message: 'Pedido 1', origin: 'Loja B' })
    );
  });

  it('guarda no máximo o limite, ficando com os mais recentes', async () => {
    const { recordError, listErrorReports, MAX_ERROR_REPORTS } = await carregar();
    // Só letras na mensagem: números são ignorados na comparação e juntariam tudo num registro.
    const letras = (index: number) =>
      index.toString(26).replace(/./g, (char) => String.fromCharCode(97 + parseInt(char, 26)));
    for (let index = 0; index <= MAX_ERROR_REPORTS; index++)
      await recordError(
        { source: 'client', message: `erro ${letras(index)}` },
        new Date(Date.UTC(2026, 0, 1, 0, 0, index))
      );
    const lista = await listErrorReports();
    expect(lista).toHaveLength(MAX_ERROR_REPORTS);
    expect(lista.at(-1)?.lastSeenAt).toBe(new Date(Date.UTC(2026, 0, 1, 0, 0, 1)).toISOString());
  });

  it('aceita só o formato esperado e corta textos longos', async () => {
    const { sanitizeErrorInput } = await carregar();
    expect(sanitizeErrorInput(null)).toBeNull();
    expect(sanitizeErrorInput({ message: '   ' })).toBeNull();
    const entrada = sanitizeErrorInput({ message: 'a'.repeat(900), source: 'hacker', stack: 42, url: '/dashboard' });
    expect(entrada).toEqual({
      source: 'client',
      message: 'a'.repeat(500),
      stack: undefined,
      url: '/dashboard',
      release: undefined,
      origin: undefined
    });
  });

  it('marcar como resolvido remove um ou todos', async () => {
    const { recordError, deleteErrorReports, listErrorReports } = await carregar();
    const primeiro = await recordError({ source: 'client', message: 'um' });
    await recordError({ source: 'client', message: 'dois' });
    expect(await deleteErrorReports(primeiro!.report.id)).toBe(1);
    expect((await listErrorReports()).map((item) => item.message)).toEqual(['dois']);
    expect(await deleteErrorReports()).toBe(1);
    expect(await listErrorReports()).toEqual([]);
  });
});
