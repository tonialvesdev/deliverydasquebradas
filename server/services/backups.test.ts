import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Item = { id: string; name: string };

const originalDataDir = process.env.DELIVERYDQ_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

/** Cada teste usa uma pasta temporária: os dados reais nunca são tocados. */
async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return { ...repositorio, ...(await import('./backups')) };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-backup-'));
  process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
});

afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originalDataDir;
});

describe('cópias de segurança pelo painel', () => {
  it('faz cópia manual e restaura os dados dela, guardando os atuais antes', async () => {
    const { createManualBackup, listBackups, readCollection, restoreFromBackup, writeCollection } = await carregar();
    await writeCollection<Item>('clientes', [{ id: 'c1', name: 'Ana' }]);
    const copia = await createManualBackup(new Date('2026-10-23T14:30:05Z'));
    expect(copia).toMatchObject({ name: 'manual-2026-10-23-143005.db', kind: 'manual' });

    await writeCollection<Item>('clientes', [
      { id: 'c1', name: 'Ana' },
      { id: 'c2', name: 'Bruno' }
    ]);
    const resultado = await restoreFromBackup(copia.name, new Date('2026-10-23T15:00:00Z'));

    expect(resultado).toMatchObject({
      records: 1,
      collections: 1,
      safetyBackup: 'antes-de-restaurar-2026-10-23-150000.db'
    });
    expect(await readCollection<Item>('clientes')).toEqual([{ id: 'c1', name: 'Ana' }]);
    // A restauração pode ser desfeita com a cópia guardada antes dela.
    await restoreFromBackup(resultado.safetyBackup, new Date('2026-10-23T15:01:00Z'));
    expect((await readCollection<Item>('clientes')).map((item) => item.id)).toEqual(['c1', 'c2']);
    expect(
      listBackups()
        .map((item) => item.kind)
        .sort()
    ).toEqual(['before-restore', 'before-restore', 'manual']);
  });

  it('recusa arquivo que não é cópia do Delivery das Quebradas sem mexer nos dados', async () => {
    const { InvalidBackupError, readCollection, restoreFromFile, writeCollection } = await carregar();
    await writeCollection<Item>('clientes', [{ id: 'c1', name: 'Ana' }]);
    const falso = join(pasta, 'planilha.db');
    writeFileSync(falso, 'isto não é um banco');

    await expect(restoreFromFile(falso)).rejects.toThrow(InvalidBackupError);
    expect(await readCollection<Item>('clientes')).toEqual([{ id: 'c1', name: 'Ana' }]);
  });

  it('recusa banco SQLite de outro programa', async () => {
    const { InvalidBackupError, restoreFromFile, writeCollection } = await carregar();
    await writeCollection<Item>('clientes', [{ id: 'c1', name: 'Ana' }]);
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
    const outro = join(pasta, 'outro.db');
    const db = new DatabaseSync(outro);
    db.exec('CREATE TABLE produtos (nome TEXT)');
    db.close();

    await expect(restoreFromFile(outro)).rejects.toThrow(InvalidBackupError);
  });

  it('não aceita nome de cópia com caminho', async () => {
    const { InvalidBackupError, restoreFromBackup } = await carregar();
    await expect(restoreFromBackup('../deliverydq.db')).rejects.toThrow(InvalidBackupError);
    await expect(restoreFromBackup('manual-2026-10-23-143005.db')).rejects.toThrow(InvalidBackupError);
  });

  it('envia as cópias para a pasta extra e mantém só as mais recentes lá', async () => {
    const { createManualBackup, readBackupSettings, runDailyBackup, setExtraDirectory, writeCollection } =
      await carregar();
    await writeCollection<Item>('clientes', [{ id: 'c1', name: 'Ana' }]);
    const nuvem = join(pasta, 'OneDrive');
    mkdirSync(nuvem);
    writeFileSync(join(nuvem, 'foto-das-ferias.jpg'), 'pessoal');

    await runDailyBackup(new Date('2026-10-22T12:00:00Z'));
    setExtraDirectory(nuvem);
    // A cópia mais recente vai na hora em que a pasta é escolhida.
    expect(existsSync(join(nuvem, 'deliverydq-2026-10-22.db'))).toBe(true);

    for (let segundo = 10; segundo < 22; segundo++) await createManualBackup(new Date(`2026-10-23T10:00:${segundo}Z`));
    const arquivos = readdirSync(nuvem);
    expect(arquivos.filter((nome) => nome.startsWith('manual-'))).toHaveLength(10);
    expect(arquivos).toContain('foto-das-ferias.jpg');
    expect(readBackupSettings()).toMatchObject({ extraDirectory: nuvem, lastExtraCopyAt: expect.any(String) });
  });

  it('valida a pasta extra', async () => {
    const { setExtraDirectory, readBackupSettings } = await carregar();
    expect(() => setExtraDirectory('pasta-relativa')).toThrow(/caminho completo/);
    expect(() => setExtraDirectory(join(pasta, 'nao-existe'))).toThrow(/não encontrada/);
    expect(setExtraDirectory('')).toEqual({ extraDirectory: '' });
    expect(readBackupSettings().extraDirectory).toBe('');
  });
});
