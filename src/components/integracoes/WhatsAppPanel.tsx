import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { WhatsAppMessage, WhatsAppStatus } from '../../types';

const time = (value: string) => new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
type SignupConfig = { ready: boolean; appId: string; configId: string; graphVersion: string; missing: string[] };
type SignupSession = { phone_number_id: string; waba_id: string };

declare global {
  interface Window {
    FB?: {
      init: (options: Record<string, unknown>) => void;
      login: (
        callback: (response: { authResponse?: { code?: string } }) => void,
        options: Record<string, unknown>
      ) => void;
    };
  }
}

async function loadMetaSdk(config: SignupConfig) {
  if (!window.FB) {
    await new Promise<void>((resolve, reject) => {
      const existing = document.getElementById('facebook-jssdk') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.id = 'facebook-jssdk';
      script.src = 'https://connect.facebook.net/pt_BR/sdk.js';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Não foi possível carregar a conexão segura da Meta.'));
      document.head.appendChild(script);
    });
  }
  if (!window.FB) throw new Error('O login da Meta não ficou disponível.');
  window.FB.init({ appId: config.appId, autoLogAppEvents: true, xfbml: false, version: config.graphVersion });
  return window.FB;
}

export function WhatsAppPanel() {
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [signup, setSignup] = useState<SignupConfig | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api.whatsappStatus(), api.whatsappMessages(), api.whatsappSignupConfig()])
      .then(([nextStatus, nextMessages, nextSignup]) => {
        if (active) {
          setStatus(nextStatus);
          setMessages(nextMessages);
          setSignup(nextSignup);
        }
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o WhatsApp.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const connectMeta = async () => {
    if (!signup?.ready) return;
    setError('');
    setConnecting(true);
    try {
      const facebook = await loadMetaSdk(signup);
      const sessionPromise = new Promise<SignupSession>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          cleanup();
          reject(new Error('A autorização da Meta expirou. Tente novamente.'));
        }, 300000);
        const receive = (event: MessageEvent) => {
          if (!['https://www.facebook.com', 'https://web.facebook.com'].includes(event.origin)) return;
          let payload: any;
          try {
            payload = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
          } catch {
            return;
          }
          if (payload?.type !== 'WA_EMBEDDED_SIGNUP') return;
          if (payload.event === 'FINISH' && payload.data?.phone_number_id && payload.data?.waba_id) {
            cleanup();
            resolve(payload.data);
          }
          if (payload.event === 'CANCEL') {
            cleanup();
            reject(new Error('A conexão com a Meta foi cancelada.'));
          }
        };
        const cleanup = () => {
          window.clearTimeout(timer);
          window.removeEventListener('message', receive);
        };
        window.addEventListener('message', receive);
      });
      const codePromise = new Promise<string>((resolve, reject) => {
        facebook.login(
          (response) =>
            response.authResponse?.code
              ? resolve(response.authResponse.code)
              : reject(new Error('A Meta não autorizou a conexão.')),
          {
            config_id: signup.configId,
            response_type: 'code',
            override_default_response_type: true,
            extras: { setup: {}, featureType: '', sessionInfoVersion: '3' }
          }
        );
      });
      const [session, code] = await Promise.all([sessionPromise, codePromise]);
      setStatus(await api.completeWhatsAppSignup(code, session.phone_number_id, session.waba_id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível conectar com a Meta.');
    } finally {
      setConnecting(false);
    }
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSending(true);
    try {
      const sent = await api.sendWhatsAppMessage(to, text);
      setMessages((current) => [...current, sent]);
      setText('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar a mensagem.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="whatsapp-panel">
      <header className="whatsapp-header">
        <div>
          <p className="eyebrow">WhatsApp oficial</p>
          <h1>Conversas do delivery</h1>
          <span>Envie e receba mensagens pela Cloud API da Meta.</span>
        </div>
        <a
          className="button secondary whatsapp-web-link"
          href="https://web.whatsapp.com/"
          target="_blank"
          rel="noreferrer"
        >
          Abrir WhatsApp Web
        </a>
      </header>

      {loading && <div className="whatsapp-state">Carregando integração...</div>}
      {!loading && status && !status.configured && (
        <div className="whatsapp-setup">
          <div className="whatsapp-mark" aria-hidden="true">
            WA
          </div>
          <div>
            <h2>Conecte seu WhatsApp Business</h2>
            <p>
              Autorize o MaisPedido pelo ambiente seguro da Meta. Você continuará nesta tela durante todo o processo.
            </p>
          </div>
          <div className="whatsapp-benefits">
            <span>✓ Conexão oficial</span>
            <span>✓ Sem leitura de QR Code</span>
            <span>✓ Tokens protegidos no servidor</span>
          </div>
          {signup?.ready ? (
            <button type="button" className="button meta-connect" onClick={connectMeta} disabled={connecting}>
              {connecting ? 'Conectando...' : 'Conectar com a Meta'}
            </button>
          ) : (
            <div className="whatsapp-admin-note">
              <strong>Conexão ainda indisponível</strong>
              <span>O administrador precisa concluir a configuração do aplicativo Meta.</span>
            </div>
          )}
        </div>
      )}

      {!loading && status?.configured && (
        <div className="whatsapp-workspace">
          <div className="whatsapp-inbox">
            <header>
              <div>
                <i />
                <strong>{status.verifiedName || 'WhatsApp conectado'}</strong>
              </div>
              <small>{status.displayPhoneNumber || `Phone ID ${status.phoneNumberId}`}</small>
            </header>
            <div className="whatsapp-messages" aria-live="polite">
              {messages.length === 0 && (
                <div className="whatsapp-empty">
                  <strong>Nenhuma conversa ainda</strong>
                  <span>As mensagens recebidas pelo webhook aparecerão aqui.</span>
                </div>
              )}
              {messages.map((message) => (
                <article key={message.id} className={message.direction}>
                  <div>
                    <strong>
                      {message.direction === 'incoming' ? message.contactName || message.from : `Para ${message.to}`}
                      {message.bot && (
                        <em className="whatsapp-bot-tag">
                          {message.handoff ? 'IA · passou para a equipe' : 'Atendente de IA'}
                        </em>
                      )}
                    </strong>
                    <small>{time(message.createdAt)}</small>
                  </div>
                  <p>{message.text}</p>
                  <span>{message.status}</span>
                </article>
              ))}
            </div>
          </div>
          <form className="whatsapp-composer" onSubmit={send}>
            <h2>Nova mensagem</h2>
            <label>
              <span>Número com DDI e DDD</span>
              <input
                value={to}
                onChange={(event) => setTo(event.target.value)}
                inputMode="tel"
                placeholder="5511999999999"
                required
              />
            </label>
            <label>
              <span>Mensagem</span>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                maxLength={4096}
                rows={7}
                placeholder="Digite a mensagem..."
                required
              />
            </label>
            <small>{text.length}/4096</small>
            <button className="button" disabled={sending}>
              {sending ? 'Enviando...' : 'Enviar pelo WhatsApp'}
            </button>
          </form>
        </div>
      )}
      {error && (
        <p className="error field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
