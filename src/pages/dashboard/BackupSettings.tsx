import { useEffect, useState } from 'react';
import { api, ApiError, type BackupFile, type BackupSettings as Settings } from '../../services/api/client';

const KIND_LABEL: Record<BackupFile['kind'], string> = {
  daily: 'Automática do dia',
  manual: 'Feita por você',
  'before-restore': 'Antes de uma restauração'
};

const formatDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

type Busy = 'create' | 'download' | 'folder' | 'restore' | null;
type PendingRestore = { kind: 'backup'; backup: BackupFile } | { kind: 'file'; file: File };

/** Cópias de segurança do banco: cópia na hora, download, pasta extra e restauração. */
export function BackupSettings() {
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [settings, setSettings] = useState<Settings>({ extraDirectory: '' });
  const [extraDirectory, setExtraDirectory] = useState('');
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [feedback, setFeedback] = useState('');
  const [folderFeedback, setFolderFeedback] = useState('');
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [restored, setRestored] = useState(false);

  const load = async () => {
    try {
      const result = await api.backups();
      setBackups(result.backups);
      setSettings(result.settings);
      setExtraDirectory(result.settings.extraDirectory);
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) setUnavailable(error.message);
      else setFeedback(errorMessage(error, 'Não foi possível carregar as cópias.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async (kind: Exclude<Busy, null>, work: () => Promise<void>) => {
    setBusy(kind);
    setFeedback('');
    try {
      await work();
    } catch (error) {
      setFeedback(errorMessage(error, 'Não foi possível concluir a operação.'));
    } finally {
      setBusy(null);
    }
  };

  const createBackup = () =>
    run('create', async () => {
      const { backup } = await api.createBackup();
      await load();
      setFeedback(`Cópia feita: ${formatDate(backup.createdAt)}.`);
    });

  const download = () =>
    run('download', async () => {
      const { blob, fileName } = await api.downloadBackup();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setFeedback('Cópia baixada. Guarde o arquivo num pen drive ou na nuvem.');
    });

  const saveFolder = async (value: string) => {
    setBusy('folder');
    setFolderFeedback('');
    try {
      const result = await api.saveBackupSettings(value);
      setSettings(result.settings);
      setExtraDirectory(result.settings.extraDirectory);
      setFolderFeedback(
        result.settings.extraDirectory ? 'Pasta salva. As próximas cópias também vão para lá.' : 'Pasta extra removida.'
      );
    } catch (error) {
      setFolderFeedback(errorMessage(error, 'Não foi possível salvar a pasta.'));
    } finally {
      setBusy(null);
    }
  };

  const chooseFolder = async () => {
    const folder = await window.deliverydqDesktop?.escolherPasta?.();
    if (folder) await saveFolder(folder);
  };

  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) setPending({ kind: 'file', file });
  };

  const confirmRestore = () => {
    if (!pending) return;
    return run('restore', async () => {
      const result =
        pending.kind === 'backup'
          ? await api.restoreBackup(pending.backup.name)
          : await api.restoreBackupFile(pending.file);
      setPending(null);
      setRestored(true);
      setFeedback(`Dados restaurados (${result.records} registros). Recarregando o sistema…`);
      setTimeout(() => window.location.reload(), 1500);
    });
  };

  const header = (
    <header>
      <h2>Cópias de segurança</h2>
      <p>O sistema guarda uma cópia por dia. Você também pode baixar uma cópia ou voltar a uma anterior.</p>
    </header>
  );

  if (loading)
    return (
      <div className="settings-page">
        {header}
        <p className="backup-feedback ui-loading">Carregando…</p>
      </div>
    );
  if (unavailable) {
    return (
      <div className="settings-page">
        {header}
        <div className="settings-row">
          <span>Indisponível aqui</span>
          <div className="settings-value">
            <strong>{unavailable}</strong>
            <small>
              Copiar e restaurar mexem nos dados de todas as lojas. Por segurança, só funcionam no computador onde o
              sistema está instalado ou para o administrador do sistema.
            </small>
          </div>
        </div>
      </div>
    );
  }

  const lastDaily = backups.find((item) => item.kind === 'daily');
  const locked = busy !== null || restored;

  return (
    <div className="settings-page backup-settings">
      {header}
      {feedback && (
        <p className="backup-feedback" role="status">
          {feedback}
        </p>
      )}

      <div className="settings-row">
        <span>Cópia automática</span>
        <div className="settings-value">
          <strong>{lastDaily ? `Última: ${formatDate(lastDaily.createdAt)}` : 'Ainda sem cópia automática'}</strong>
          <small>Uma por dia, guardando as 7 mais recentes neste computador.</small>
        </div>
        <span className="settings-badge verified">Ativa</span>
      </div>

      <div className="settings-row">
        <span>Cópia agora</span>
        <div className="settings-value">
          <strong>Antes de mudanças grandes</strong>
          <small>Faça uma cópia na hora ou baixe um arquivo para guardar fora do computador.</small>
        </div>
        <div className="backup-actions">
          <button type="button" disabled={locked} onClick={createBackup}>
            {busy === 'create' ? 'Copiando…' : 'Fazer cópia agora'}
          </button>
          <button type="button" disabled={locked} onClick={download}>
            {busy === 'download' ? 'Preparando…' : 'Baixar cópia'}
          </button>
        </div>
      </div>

      <form
        className="settings-row integration-channel-row"
        onSubmit={(event) => {
          event.preventDefault();
          void saveFolder(extraDirectory);
        }}
      >
        <span>Pasta extra</span>
        <label className="integration-channel-field">
          <span>Ex.: uma pasta do OneDrive ou do Google Drive, para ter a cópia também na nuvem</span>
          <input
            value={extraDirectory}
            maxLength={400}
            placeholder="C:\Users\voce\OneDrive\Delivery das Quebradas"
            onChange={(event) => {
              setExtraDirectory(event.target.value);
              setFolderFeedback('');
            }}
          />
        </label>
        <div className="backup-actions">
          {window.deliverydqDesktop?.escolherPasta && (
            <button type="button" disabled={locked} onClick={() => void chooseFolder()}>
              Escolher…
            </button>
          )}
          <button type="submit" disabled={locked || extraDirectory.trim() === settings.extraDirectory}>
            {busy === 'folder' ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
        {(folderFeedback || settings.lastExtraError || settings.lastExtraCopyAt) && (
          <small className="integration-channel-feedback" role="status">
            {folderFeedback ||
              settings.lastExtraError ||
              `Última cópia enviada: ${formatDate(settings.lastExtraCopyAt!)}`}
          </small>
        )}
      </form>

      <div className="settings-row">
        <span>Restaurar de um arquivo</span>
        <div className="settings-value">
          <strong>Arquivo baixado antes (.db ou .json.gz)</strong>
          <small>Use para levar os dados para outro computador ou depois de formatar.</small>
        </div>
        <label className={`settings-photo-button${locked ? ' is-disabled' : ''}`}>
          Escolher arquivo
          <input type="file" accept=".db,.gz" disabled={locked} onChange={chooseFile} />
        </label>
      </div>

      {pending && (
        <div className="backup-confirm" role="alertdialog" aria-label="Confirmar restauração">
          <div>
            <strong>
              Restaurar{' '}
              {pending.kind === 'backup'
                ? `a cópia de ${formatDate(pending.backup.createdAt)}`
                : `o arquivo “${pending.file.name}”`}
              ?
            </strong>
            <p>
              Todos os dados atuais (pedidos, cardápio, clientes e contas) serão substituídos pelos da cópia. Antes
              disso, o sistema guarda uma cópia dos dados de agora, para você poder desfazer.
            </p>
          </div>
          <div className="backup-actions">
            <button type="button" disabled={busy === 'restore'} onClick={() => setPending(null)}>
              Cancelar
            </button>
            <button type="button" className="danger" disabled={busy === 'restore'} onClick={confirmRestore}>
              {busy === 'restore' ? 'Restaurando…' : 'Restaurar'}
            </button>
          </div>
        </div>
      )}

      <div className="backup-list">
        <h3>Cópias guardadas neste computador</h3>
        {backups.length === 0 && <p className="backup-empty ui-empty is-compact">Nenhuma cópia ainda.</p>}
        {backups.map((backup) => (
          <div className="backup-item" key={backup.name}>
            <div>
              <strong>{formatDate(backup.createdAt)}</strong>
              <small>
                {KIND_LABEL[backup.kind]} · {formatSize(backup.size)}
              </small>
            </div>
            <button type="button" disabled={locked} onClick={() => setPending({ kind: 'backup', backup })}>
              Restaurar
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
