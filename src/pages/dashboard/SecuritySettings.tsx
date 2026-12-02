import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { WHATSAPP } from '../../config/recursos';
import { securityApi, type PrivacyRequestView, type TwoFactorStatus } from '../../services/api/security';

const errorText = (reason: unknown, fallback: string) => (reason instanceof Error ? reason.message : fallback);
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
/** Segredo em grupos de 4, para digitar no aplicativo sem se perder. */
const grouped = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim();

type Step =
  | { kind: 'idle' }
  | { kind: 'password' }
  | { kind: 'scan'; secret: string; uri: string; qr: string }
  | { kind: 'codes'; codes: string[]; title: string }
  | { kind: 'regenerate' }
  | { kind: 'disable' }
  | { kind: 'whatsapp-start' }
  | { kind: 'whatsapp-code'; phone: string };

/** Botão "Mandar código no WhatsApp" dos formulários que pedem um código (contas com o WhatsApp ligado). */
function WhatsappCodeButton({ onSent }: { onSent: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const result = await securityApi.sendWhatsappTwoFactorCode();
      onSent(`Código mandado para o WhatsApp ${result.phone}.`);
    } catch (reason) {
      onSent(errorText(reason, 'Não foi possível mandar o código.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void send()}>
      {busy ? 'Mandando…' : 'Mandar código no WhatsApp'}
    </button>
  );
}

/** Códigos de recuperação: mostrados uma vez, com copiar e baixar. */
function RecoveryCodes({ codes, title, onDone }: { codes: string[]; title: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Delivery das Quebradas — códigos de recuperação\nCada código vale uma vez.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    link.download = 'deliverydq-codigos-de-recuperacao.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <div className="two-factor-panel">
      <strong>{title}</strong>
      <p>
        Guarde estes códigos num lugar seguro (papel, gerenciador de senhas). Se perder o celular, cada um deles entra
        uma vez no lugar do código do aplicativo. <b>Eles não aparecem de novo.</b>
      </p>
      <ol className="two-factor-codes" aria-label="Códigos de recuperação">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <div className="location-actions">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(text)
              .then(() => setCopied(true))
              .catch(() => undefined);
          }}
        >
          {copied ? 'Copiados' : 'Copiar'}
        </button>
        <button type="button" onClick={download}>
          Baixar .txt
        </button>
        <button type="submit" onClick={onDone}>
          Já guardei
        </button>
      </div>
    </div>
  );
}

/** Verificação em duas etapas da pessoa logada: ativar, códigos de recuperação e desativar. */
export function TwoFactorRow() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = () =>
    securityApi
      .twoFactorStatus()
      .then(setStatus)
      .catch((reason) => setFeedback(errorText(reason, 'Não foi possível carregar a verificação em duas etapas.')));
  useEffect(() => {
    void load();
  }, []);

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setFeedback('');
    try {
      await work();
    } catch (reason) {
      setFeedback(errorText(reason, fallback));
    } finally {
      setBusy(false);
    }
  };

  const field = (event: FormEvent<HTMLFormElement>, name: string) =>
    String(new FormData(event.currentTarget).get(name) ?? '');

  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = field(event, 'password');
    void run(async () => {
      const setup = await securityApi.startTwoFactor(password);
      const qr = await QRCode.toDataURL(setup.uri, { margin: 1, width: 200, errorCorrectionLevel: 'M' });
      setStep({ kind: 'scan', ...setup, qr });
    }, 'Não foi possível começar a ativação.');
  };

  const confirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = field(event, 'code');
    void run(async () => {
      const result = await securityApi.confirmTwoFactor(code);
      if (result.recoveryCodes.length)
        setStep({ kind: 'codes', codes: result.recoveryCodes, title: 'Verificação em duas etapas ativada' });
      else {
        setStep({ kind: 'idle' });
        setFeedback('Aplicativo autenticador ativado.');
      }
      await load();
    }, 'Não foi possível confirmar o código.');
  };

  const startWhatsapp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = field(event, 'password');
    const phone = field(event, 'phone');
    void run(async () => {
      const result = await securityApi.startWhatsappTwoFactor(password, phone);
      setStep({ kind: 'whatsapp-code', phone: result.phone });
    }, 'Não foi possível mandar o código.');
  };

  const confirmWhatsapp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = field(event, 'code');
    void run(async () => {
      const result = await securityApi.confirmWhatsappTwoFactor(code);
      if (result.recoveryCodes.length)
        setStep({ kind: 'codes', codes: result.recoveryCodes, title: 'Verificação em duas etapas ativada' });
      else {
        setStep({ kind: 'idle' });
        setFeedback(result.message);
      }
      await load();
    }, 'Não foi possível confirmar o código.');
  };

  const regenerate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = field(event, 'code');
    void run(async () => {
      const result = await securityApi.regenerateRecoveryCodes(code);
      setStep({ kind: 'codes', codes: result.recoveryCodes, title: 'Códigos de recuperação novos' });
      await load();
    }, 'Não foi possível gerar os códigos.');
  };

  const disable = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = field(event, 'password');
    const code = field(event, 'code');
    const method = field(event, 'method');
    void run(async () => {
      const result = await securityApi.disableTwoFactor(
        password,
        code,
        method === 'totp' || method === 'whatsapp' ? method : undefined
      );
      setStep({ kind: 'idle' });
      await load();
      setFeedback(result.message);
    }, 'Não foi possível desativar.');
  };

  const cancel = () => {
    setStep({ kind: 'idle' });
    setFeedback('');
  };
  const enabled = Boolean(status?.enabled);
  const both = Boolean(status?.totp && status?.whatsapp);
  const methodsText = !enabled
    ? 'Desativada'
    : [status?.totp && 'Aplicativo autenticador', status?.whatsapp && `WhatsApp ${status.whatsappPhone}`]
        .filter(Boolean)
        .join(' e ');
  const description = !status
    ? 'Carregando…'
    : status.demo
      ? 'A conta de demonstração é compartilhada e não usa verificação em duas etapas.'
      : enabled
        ? `Ativa desde ${day(status.enabledAt)} · ${status.recoveryRemaining} ${status.recoveryRemaining === 1 ? 'código de recuperação restante' : 'códigos de recuperação restantes'}`
        : 'Além da senha, o login pede um código mandado no seu WhatsApp ou gerado no aplicativo autenticador (Google Authenticator).';
  const codeLabel = status?.whatsapp
    ? status.totp
      ? 'Código do aplicativo ou do WhatsApp'
      : 'Código do WhatsApp'
    : 'Código do aplicativo';
  const openStep = (next: Step) => {
    setFeedback('');
    setStep(next);
  };

  return (
    <>
      {status?.recommended && !enabled && !status.demo && (
        <div className="two-factor-alert" role="alert">
          <strong>Ative a verificação em duas etapas nesta conta de administrador.</strong>
          <span>
            Ela dá acesso a todas as lojas, planos e links de redefinição de senha. Só a senha é pouco: se ela vazar,
            quem tiver o código do seu celular ainda é o único que entra.
          </span>
        </div>
      )}
      <div className={`settings-row location-row two-factor-row${step.kind !== 'idle' ? ' is-editing' : ''}`}>
        <span>Verificação em duas etapas</span>
        {step.kind === 'idle' && (
          <>
            <div className="settings-value">
              <strong>{methodsText}</strong>
              <small>{feedback || description}</small>
            </div>
            {status &&
              !status.demo &&
              (enabled ? (
                <div className="two-factor-actions">
                  <span className="settings-badge verified">Ativa</span>
                  {WHATSAPP && !status.whatsapp && (
                    <button type="button" onClick={() => openStep({ kind: 'whatsapp-start' })}>
                      Adicionar WhatsApp
                    </button>
                  )}
                  {!status.totp && (
                    <button type="button" onClick={() => openStep({ kind: 'password' })}>
                      Adicionar aplicativo
                    </button>
                  )}
                  <button type="button" onClick={() => openStep({ kind: 'regenerate' })}>
                    Novos códigos
                  </button>
                  <button type="button" onClick={() => openStep({ kind: 'disable' })}>
                    Desativar
                  </button>
                </div>
              ) : (
                <div className="two-factor-actions">
                  {WHATSAPP && (
                    <button type="button" onClick={() => openStep({ kind: 'whatsapp-start' })}>
                      Ativar pelo WhatsApp
                    </button>
                  )}
                  <button type="button" onClick={() => openStep({ kind: 'password' })}>
                    Ativar pelo aplicativo
                  </button>
                </div>
              ))}
          </>
        )}

        {step.kind === 'password' && (
          <form className="location-editor two-factor-editor" onSubmit={start}>
            <p className="two-factor-lead">
              Para começar, confirme sua senha. Depois você vai ler um QR Code com o aplicativo autenticador do celular
              (Google Authenticator, Microsoft Authenticator, Authy…).
            </p>
            <label>
              <span>Senha atual</span>
              <input name="password" type="password" autoComplete="current-password" required autoFocus />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Aguarde…' : 'Continuar'}
              </button>
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}

        {step.kind === 'scan' && (
          <form className="location-editor two-factor-editor" onSubmit={confirm}>
            <div className="two-factor-scan">
              <img src={step.qr} width={200} height={200} alt="QR Code para o aplicativo autenticador" />
              <div>
                <p>
                  <b>1.</b> No aplicativo, toque em adicionar conta e leia o QR Code.
                </p>
                <p>
                  <b>2.</b> Não dá para ler? Digite este código no aplicativo (chave de configuração, baseada em tempo):
                </p>
                <code className="two-factor-secret" data-secret={step.secret}>
                  {grouped(step.secret)}
                </code>
                <p>
                  <b>3.</b> Digite o código de 6 dígitos que aparecer.
                </p>
              </div>
            </div>
            <label>
              <span>Código de 6 dígitos</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                maxLength={7}
                required
                autoFocus
                placeholder="000000"
              />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Conferindo…' : 'Ativar'}
              </button>
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}

        {step.kind === 'whatsapp-start' && (
          <form className="location-editor two-factor-editor password-editor" onSubmit={startWhatsapp}>
            <p className="two-factor-lead">
              A cada login, depois da senha, chega um código de 6 dígitos no seu WhatsApp. Confirme sua senha e o
              número: vamos mandar um código para ele agora.
            </p>
            <label>
              <span>Senha atual</span>
              <input name="password" type="password" autoComplete="current-password" required autoFocus />
            </label>
            <label>
              <span>Seu WhatsApp com DDD</span>
              <input name="phone" inputMode="tel" autoComplete="tel" required placeholder="(21) 99999-9999" />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Mandando…' : 'Mandar código'}
              </button>
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}

        {step.kind === 'whatsapp-code' && (
          <form className="location-editor two-factor-editor" onSubmit={confirmWhatsapp}>
            <p className="two-factor-lead">
              Digite o código que chegou no WhatsApp {step.phone}. Ele vale por 5 minutos.
            </p>
            <label>
              <span>Código de 6 dígitos</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,7}"
                maxLength={7}
                required
                autoFocus
                placeholder="000000"
              />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Conferindo…' : 'Ativar'}
              </button>
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}

        {step.kind === 'codes' && <RecoveryCodes codes={step.codes} title={step.title} onDone={cancel} />}

        {step.kind === 'regenerate' && (
          <form className="location-editor two-factor-editor" onSubmit={regenerate}>
            <p className="two-factor-lead">
              Os códigos de recuperação atuais deixam de valer. Para gerar novos, digite um código de verificação.
            </p>
            <label>
              <span>{codeLabel}</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={14}
                required
                autoFocus
                placeholder="000000"
              />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Gerando…' : 'Gerar códigos'}
              </button>
              {status?.whatsapp && <WhatsappCodeButton onSent={setFeedback} />}
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}

        {step.kind === 'disable' && (
          <form className="location-editor two-factor-editor password-editor" onSubmit={disable}>
            <p className="two-factor-lead">
              Sem a verificação, só a senha protege sua conta. Confirme com a senha e um código (do aplicativo, do
              WhatsApp ou de recuperação).
            </p>
            {both && (
              <label>
                <span>O que desativar</span>
                <select name="method" defaultValue="all">
                  <option value="all">Tudo (aplicativo e WhatsApp)</option>
                  <option value="totp">Só o aplicativo autenticador</option>
                  <option value="whatsapp">Só o código pelo WhatsApp</option>
                </select>
              </label>
            )}
            <label>
              <span>Senha atual</span>
              <input name="password" type="password" autoComplete="current-password" required autoFocus />
            </label>
            <label>
              <span>Código</span>
              <input name="code" autoComplete="one-time-code" maxLength={14} required placeholder="000000" />
            </label>
            <div className="location-actions">
              <button type="submit" disabled={busy}>
                {busy ? 'Aguarde…' : 'Desativar'}
              </button>
              {status?.whatsapp && <WhatsappCodeButton onSent={setFeedback} />}
              <button type="button" disabled={busy} onClick={cancel}>
                Cancelar
              </button>
            </div>
            {feedback && (
              <small className="location-feedback" role="alert">
                {feedback}
              </small>
            )}
          </form>
        )}
      </div>
      {status?.secretUnreadable && (
        <p className="two-factor-alert" role="alert">
          A chave do servidor mudou e o código do aplicativo não confere mais. Entre com um código de recuperação,
          desative e ative de novo.
        </p>
      )}
    </>
  );
}

const REQUEST_LABEL: Record<PrivacyRequestView['type'], string> = {
  customer_export: 'Exportação dos dados de um cliente',
  customer_anonymize: 'Exclusão dos dados de um cliente',
  account_export: 'Exportação dos dados da conta'
};

/** LGPD: "Exportar meus dados" e, para o dono, o registro das solicitações atendidas. */
export function PrivacyRows({ isOwner }: { isOwner: boolean }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [requests, setRequests] = useState<PrivacyRequestView[] | null>(null);

  const loadRequests = () => {
    if (isOwner)
      securityApi
        .privacyRequests()
        .then(({ requests: list }) => setRequests(list))
        .catch(() => setRequests([]));
  };
  useEffect(loadRequests, [isOwner]);

  const exportData = async () => {
    setBusy(true);
    setFeedback('');
    try {
      const name = await securityApi.exportAccount();
      setFeedback(`Arquivo ${name} baixado.`);
      loadRequests();
    } catch (reason) {
      setFeedback(errorText(reason, 'Não foi possível exportar.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="settings-row">
        <span>Meus dados (LGPD)</span>
        <div className="settings-value">
          <strong>Exportar meus dados</strong>
          <small>
            {feedback ||
              (isOwner
                ? 'Arquivo JSON com sua conta e os dados da loja (cardápio, pedidos, clientes…). Senhas e tokens de integração não entram.'
                : 'Arquivo JSON com os dados da sua conta.')}
          </small>
        </div>
        <button type="button" disabled={busy} onClick={() => void exportData()}>
          {busy ? 'Gerando…' : 'Exportar'}
        </button>
      </div>
      {isOwner && (
        <div className="settings-row privacy-log-row">
          <span>Solicitações LGPD</span>
          <div className="settings-value">
            <strong>Registro para comprovação</strong>
            <small>
              Exportações e exclusões feitas pela ficha do cliente no CRM ficam registradas aqui: quem pediu, quando e o
              quê. Nenhum dado pessoal do cliente é guardado no registro.
            </small>
            {requests && requests.length > 0 && (
              <ul className="privacy-log">
                {requests.slice(0, 8).map((item) => (
                  <li key={item.id}>
                    <b>{REQUEST_LABEL[item.type]}</b>
                    <span>
                      {new Date(item.createdAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}{' '}
                      · {item.requestedBy.name || item.requestedBy.email} · {item.subject}
                      {item.orderNumbers?.length
                        ? ` (pedidos ${item.orderNumbers.map((number) => `#${number}`).join(', ')})`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {requests && requests.length === 0 && <small>Nenhuma solicitação registrada ainda.</small>}
          </div>
        </div>
      )}
    </>
  );
}
