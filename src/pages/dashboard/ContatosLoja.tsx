import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { Business, StoreContacts } from '../../types';
import { AgentAvatar } from './Avatars';

type Kind = 'store' | 'owner';

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Um número travado: mostra o confirmado e só troca pedindo um código no WhatsApp do número novo. */
function PhoneRow({
  kind,
  label,
  hint,
  value,
  verified,
  canManage,
  onConfirmed
}: {
  kind: Kind;
  label: string;
  hint: string;
  value: string;
  verified: boolean;
  canManage: boolean;
  onConfirmed: (result: { contacts: StoreContacts; business: Business }) => void;
}) {
  const [step, setStep] = useState<'view' | 'phone' | 'code'>('view');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const sendCode = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      const result = await api.requestPhoneCode(kind, phone);
      setSentTo(result.phone);
      setCode('');
      setStep('code');
      setWait(Math.round(result.resendAfterMs / 1000));
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível enviar o código.');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFeedback('');
    try {
      const result = await api.confirmPhoneCode(kind, code);
      onConfirmed(result);
      setStep('view');
      setFeedback('Número confirmado.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível confirmar.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setStep('view');
    setFeedback('');
    setPhone('');
    setCode('');
  };

  return (
    <div className={`settings-row contact-phone-row${step !== 'view' ? ' is-editing' : ''}`}>
      <span>{label}</span>
      {step === 'view' && (
        <>
          <div className="settings-value">
            <strong>{value || 'Não informado'}</strong>
            <small>{feedback || hint}</small>
          </div>
          <div className="contact-phone-actions">
            {value && (
              <span className={`settings-badge${verified ? ' verified' : ''}`}>
                {verified ? 'Confirmado' : 'Não confirmado'}
              </span>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setPhone(verified ? '' : value);
                  setFeedback('');
                  setStep('phone');
                }}
              >
                {!value ? 'Adicionar' : verified ? 'Trocar número' : 'Confirmar'}
              </button>
            )}
          </div>
        </>
      )}
      {step === 'phone' && (
        <form className="location-editor contact-phone-editor" onSubmit={sendCode}>
          <label>
            <span>Número do WhatsApp com DDD</span>
            <input
              value={phone}
              maxLength={24}
              inputMode="tel"
              autoComplete="tel"
              placeholder="(21) 99999-9999"
              autoFocus
              onChange={(event) => {
                setPhone(event.target.value);
                setFeedback('');
              }}
            />
          </label>
          <div className="location-actions">
            <button type="submit" disabled={busy || !phone.trim()}>
              {busy ? 'Enviando…' : 'Enviar código'}
            </button>
            <button type="button" disabled={busy} onClick={cancel}>
              Cancelar
            </button>
          </div>
          <small className="location-feedback" role={feedback ? 'alert' : undefined}>
            {feedback || 'Vamos mandar um código de 6 dígitos no WhatsApp deste número.'}
          </small>
        </form>
      )}
      {step === 'code' && (
        <form className="location-editor contact-phone-editor" onSubmit={confirm}>
          <label>
            <span>Código enviado para {sentTo}</span>
            <input
              className="contact-phone-code"
              value={code}
              maxLength={6}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              autoFocus
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, ''));
                setFeedback('');
              }}
            />
          </label>
          <div className="location-actions">
            <button type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Conferindo…' : 'Confirmar'}
            </button>
            <button type="button" disabled={busy || wait > 0} onClick={() => void sendCode()}>
              {wait > 0 ? `Reenviar (${wait}s)` : 'Reenviar'}
            </button>
            <button type="button" disabled={busy} onClick={cancel}>
              Cancelar
            </button>
          </div>
          <small className="location-feedback" role={feedback ? 'alert' : undefined}>
            {feedback || 'O código vale por 10 minutos.'}
          </small>
        </form>
      )}
    </div>
  );
}

/**
 * WhatsApp da loja (por onde o robô atende os clientes) e do responsável (quem recebe do Dante o resumo
 * do dia e os cancelamentos). Os dois ficam travados: só mudam com o código enviado ao número novo.
 */
export function ContatosLoja({
  canManage,
  onBusinessChange
}: {
  canManage: boolean;
  onBusinessChange: (business: Business) => void;
}) {
  const [contacts, setContacts] = useState<StoreContacts | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState('');

  useEffect(() => {
    if (!canManage) return;
    api
      .storeContacts()
      .then(setContacts)
      .catch(() => setContacts(null));
  }, [canManage]);

  if (!canManage || !contacts) return null;

  const confirmed = ({ contacts: next, business }: { contacts: StoreContacts; business: Business }) => {
    setContacts(next);
    onBusinessChange(business);
  };

  const toggle = async (key: 'dailyReport' | 'cancellations', value: boolean) => {
    setSaving(true);
    setAlertFeedback('');
    try {
      setContacts(await api.saveOwnerAlerts({ [key]: value }));
    } catch (error) {
      setAlertFeedback(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setAlertFeedback('');
    try {
      const result = await api.sendTestReport();
      setAlertFeedback(
        `Resumo enviado (${result.orders} ${result.orders === 1 ? 'pedido' : 'pedidos'} nas últimas 20 horas).`
      );
    } catch (error) {
      setAlertFeedback(error instanceof Error ? error.message : 'Não foi possível enviar.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <PhoneRow
        kind="store"
        label="WhatsApp da loja"
        hint={
          contacts.whatsappVerifiedAt
            ? 'Número por onde o robô atende os clientes. Ele precisa estar conectado na tela WhatsApp.'
            : 'Número por onde o robô atende os clientes. Ao conectar este número na tela WhatsApp, ele fica confirmado sozinho (ou clique em Confirmar para receber um código).'
        }
        value={contacts.whatsapp}
        verified={Boolean(contacts.whatsappVerifiedAt)}
        canManage={canManage}
        onConfirmed={confirmed}
      />
      <PhoneRow
        kind="owner"
        label="WhatsApp do responsável"
        hint="Recebe do Dante o resumo do dia e cada pedido cancelado."
        value={contacts.ownerWhatsapp}
        verified={Boolean(contacts.ownerWhatsappVerifiedAt)}
        canManage={canManage}
        onConfirmed={confirmed}
      />
      {contacts.ownerWhatsapp && (
        <div className="settings-row owner-alerts-row">
          <span>Avisos do Dante</span>
          <div className="settings-value owner-alerts">
            <div className="owner-alerts-agent">
              <AgentAvatar id="dante" />
              <div>
                <strong>Dante · Gestor</strong>
                <small>Manda no WhatsApp do responsável, pelo WhatsApp conectado da loja.</small>
              </div>
            </div>
            <label>
              <input
                type="checkbox"
                checked={contacts.ownerAlerts.dailyReport}
                disabled={saving}
                onChange={(event) => void toggle('dailyReport', event.target.checked)}
              />
              <span>
                <strong>Resumo do dia quando a loja fecha</strong>
                <small>
                  Faturamento, pedidos, ticket médio, canais, mais vendidos e comparação com a semana passada.
                </small>
              </span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={contacts.ownerAlerts.cancellations}
                disabled={saving}
                onChange={(event) => void toggle('cancellations', event.target.checked)}
              />
              <span>
                <strong>Pedido cancelado</strong>
                <small>Na hora, com o número do pedido, o cliente, o valor e o motivo.</small>
              </span>
            </label>
            <small className={contacts.lastError && !alertFeedback ? 'owner-alerts-error' : undefined}>
              {alertFeedback ||
                (contacts.lastError
                  ? `Último envio falhou: ${contacts.lastError}`
                  : contacts.lastReportAt
                    ? `Último resumo enviado em ${dataHora(contacts.lastReportAt)}.`
                    : '')}
            </small>
          </div>
          <button type="button" disabled={testing} onClick={() => void sendTest()}>
            {testing ? 'Enviando…' : 'Enviar resumo de teste'}
          </button>
        </div>
      )}
    </>
  );
}
