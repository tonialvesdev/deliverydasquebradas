import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  backupDatabase,
  backupDirectoryPath,
  backupExtension,
  dataDirectoryPath,
  inspectBackup,
  InvalidBackupError,
  restoreDatabase,
  snapshotDatabase,
  type BackupSummary
} from '../database/repository';

/**
 * Cópias de segurança vistas pelo painel: as diárias automáticas, as feitas pelo
 * botão "Fazer cópia agora" e as guardadas logo antes de cada restauração.
 * Opcionalmente, cada cópia nova também vai para uma pasta extra (ex.: uma pasta
 * do OneDrive ou do Google Drive), o que dá uma cópia fora do computador sem servidor.
 *
 * Com o banco Postgres, as cópias são exportações lógicas (.json.gz) e não arquivos .db;
 * o resto (lista, limites, pasta extra, restauração) funciona igual.
 */

export type BackupKind = 'daily' | 'manual' | 'before-restore';
export type BackupFile = { name: string; kind: BackupKind; createdAt: string; size: number };
export type BackupSettings = { extraDirectory: string; lastExtraCopyAt?: string; lastExtraError?: string };

// .db: SQLite; .json.gz: exportação do Postgres. As duas aparecem na lista e podem ser restauradas.
const KINDS: { kind: BackupKind; pattern: RegExp; keep: number }[] = [
  { kind: 'daily', pattern: /^maispedido-\d{4}-\d{2}-\d{2}\.(db|json\.gz)$/, keep: 7 },
  { kind: 'manual', pattern: /^manual-\d{4}-\d{2}-\d{2}-\d{6}\.(db|json\.gz)$/, keep: 10 },
  { kind: 'before-restore', pattern: /^antes-de-restaurar-\d{4}-\d{2}-\d{2}-\d{6}\.(db|json\.gz)$/, keep: 5 }
];

// `.local.json` não é importado como coleção pelo repositório.
const SETTINGS_FILE = 'backup-settings.local.json';

const kindOf = (name: string) => KINDS.find((item) => item.pattern.test(name))?.kind;

/** 2026-10-23T14:30:05.123Z → 2026-10-23-143005 */
const stamp = (now: Date) => now.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');

/** Mantém em `directory` só as cópias mais recentes de cada tipo. Arquivos de outros nomes não são tocados. */
function prune(directory: string) {
  const files = readdirSync(directory);
  for (const { pattern, keep } of KINDS) {
    files
      .filter((file) => pattern.test(file))
      .sort()
      .reverse()
      .slice(keep)
      .forEach((file) => rmSync(path.join(directory, file), { force: true }));
  }
}

/* ---------- configuração ---------- */

const settingsPath = () => path.join(dataDirectoryPath(), SETTINGS_FILE);

export function readBackupSettings(): BackupSettings {
  try {
    const saved = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<BackupSettings>;
    return {
      extraDirectory: typeof saved.extraDirectory === 'string' ? saved.extraDirectory : '',
      lastExtraCopyAt: saved.lastExtraCopyAt,
      lastExtraError: saved.lastExtraError
    };
  } catch {
    return { extraDirectory: '' };
  }
}

function writeBackupSettings(settings: BackupSettings) {
  mkdirSync(dataDirectoryPath(), { recursive: true });
  writeFileSync(settingsPath(), `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
}

/**
 * Define (ou limpa, com texto vazio) a pasta extra. A pasta precisa existir e aceitar
 * gravação; a cópia mais recente é enviada na hora, para o usuário já ver o resultado.
 */
export function setExtraDirectory(value: string): BackupSettings {
  const directory = value.trim();
  if (!directory) {
    writeBackupSettings({ extraDirectory: '' });
    return readBackupSettings();
  }
  if (!path.isAbsolute(directory))
    throw new InvalidBackupError(
      'Informe o caminho completo da pasta, por exemplo C:\\Users\\voce\\OneDrive\\Backups.'
    );
  if (!existsSync(directory) || !statSync(directory).isDirectory())
    throw new InvalidBackupError('Pasta não encontrada. Crie a pasta antes e confira o caminho.');
  const probe = path.join(directory, `.maispedido-teste-${randomUUID()}`);
  try {
    writeFileSync(probe, 'ok');
    rmSync(probe, { force: true });
  } catch {
    throw new InvalidBackupError('O sistema não tem permissão para gravar nessa pasta.');
  }
  if (path.resolve(directory) === path.resolve(backupDirectoryPath()))
    throw new InvalidBackupError('Escolha uma pasta diferente da pasta interna de cópias.');

  writeBackupSettings({ extraDirectory: directory });
  const newest = listBackups()[0];
  if (newest) copyToExtraDirectory(path.join(backupDirectoryPath(), newest.name));
  return readBackupSettings();
}

/** Envia a cópia para a pasta extra, se configurada. Nunca lança: a falha fica registrada para o painel. */
function copyToExtraDirectory(file: string) {
  const settings = readBackupSettings();
  if (!settings.extraDirectory) return;
  try {
    copyFileSync(file, path.join(settings.extraDirectory, path.basename(file)));
    prune(settings.extraDirectory);
    writeBackupSettings({ extraDirectory: settings.extraDirectory, lastExtraCopyAt: new Date().toISOString() });
  } catch (error) {
    writeBackupSettings({
      ...settings,
      lastExtraError: `Não foi possível copiar para a pasta extra: ${(error as Error).message}`
    });
  }
}

/* ---------- cópias ---------- */

export function listBackups(): BackupFile[] {
  const directory = backupDirectoryPath();
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .flatMap((name) => {
      const kind = kindOf(name);
      if (!kind) return [];
      const info = statSync(path.join(directory, name));
      return [{ name, kind, createdAt: info.mtime.toISOString(), size: info.size }];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Cópia diária (uma por dia) e envio para a pasta extra. */
export async function runDailyBackup(now = new Date()) {
  const file = await backupDatabase(now);
  if (file) copyToExtraDirectory(file);
  return file;
}

async function snapshot(prefix: 'manual' | 'antes-de-restaurar', now: Date) {
  const directory = backupDirectoryPath();
  mkdirSync(directory, { recursive: true });
  const name = `${prefix}-${stamp(now)}${backupExtension()}`;
  const file = path.join(directory, name);
  // Dois cliques no mesmo segundo: a cópia daquele segundo já existe e serve.
  if (!existsSync(file)) await snapshotDatabase(file);
  prune(directory);
  return file;
}

export async function createManualBackup(now = new Date()): Promise<BackupFile> {
  const file = await snapshot('manual', now);
  copyToExtraDirectory(file);
  return listBackups().find((item) => item.name === path.basename(file))!;
}

/** Arquivo temporário com o banco inteiro, para download. Quem chama apaga depois de enviar. */
export async function exportBackup() {
  const directory = backupDirectoryPath();
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `exportacao-${randomUUID()}.tmp`);
  await snapshotDatabase(file);
  return file;
}

/** Caminho para receber um arquivo enviado pelo usuário antes de validar. */
export function uploadPath() {
  const directory = backupDirectoryPath();
  mkdirSync(directory, { recursive: true });
  return path.join(directory, `envio-${randomUUID()}.tmp`);
}

export type RestoreResult = BackupSummary & { safetyBackup: string };

/**
 * Restaura a partir de um arquivo já no disco. Antes de trocar os dados, guarda
 * os atuais em `antes-de-restaurar-…` para que a restauração possa ser desfeita.
 */
export async function restoreFromFile(file: string, now = new Date()): Promise<RestoreResult> {
  const summary = await inspectBackup(file);
  const safety = await snapshot('antes-de-restaurar', now);
  await restoreDatabase(file);
  return { ...summary, safetyBackup: path.basename(safety) };
}

/** Restaura uma das cópias listadas. O nome precisa ser de uma cópia conhecida (sem caminhos). */
export async function restoreFromBackup(name: string, now = new Date()): Promise<RestoreResult> {
  if (!kindOf(name)) throw new InvalidBackupError('Cópia de segurança não encontrada.');
  const file = path.join(backupDirectoryPath(), name);
  if (!existsSync(file)) throw new InvalidBackupError('Cópia de segurança não encontrada.');
  // A cópia de segurança desta restauração não pode apagar (por limite de quantidade) o arquivo em uso.
  const temporary = uploadPath();
  copyFileSync(file, temporary);
  try {
    return await restoreFromFile(temporary, now);
  } finally {
    rmSync(temporary, { force: true });
  }
}
