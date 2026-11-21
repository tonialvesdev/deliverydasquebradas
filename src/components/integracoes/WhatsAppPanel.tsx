import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { WhatsAppMessage, WhatsAppStatus } from '../../types';
import { readSignupEvent, type SignupSession } from '../../utils/whatsappSignup';
import { useLiveFeed } from '../../services/liveFeed';
import { abrirWhatsAppWeb } from '../ui';
import { WhatsAppWebConnect, type MetodoWeb } from './WhatsAppWebConnect';

type Aba = MetodoWeb | 'meta';
const STATUS: Record<string, string> = {
  sent: 'enviada',
  delivered: 'entregue',
  read: 'lida',
  received: 'recebida',
  failed: 'não enviada'
};
/** Enquanto a conexão está em andamento (QR, código, reconexão), a tela confere o estado a cada 2 segundos. */
const ACOMPANHAR: string[] = ['iniciando', 'qr', 'codigo', 'reconectando'];

const time = (value: string) => new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
type SignupConfig = { ready: boolean; appId: string; configId: string; graphVersion: string; missing: string[] };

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
  const [aba, setAba] = useState<Aba>('qr');
  const [desconectando, setDesconectando] = useState(false);
  // Mensagens novas chegam pelo canal ao vivo do painel; a lista local cobre o primeiro carregamento e os envios.
  const live = useLiveFeed();
  const lista = live.messages && live.messages.length >= messages.length ? live.messages : messages;
  const webStatus = status?.web?.status ?? '';
  useEffect(() => {
    if (!ACOMPANHAR.includes(webStatus)) return;
    const timer = window.setInterval(() => {
      api
        .whatsappStatus()
        .then(setStatus)
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [webStatus]);
  // Conectou pelo WhatsApp Web: traz as conversas que já chegaram.
  useEffect(() => {
    if (!status?.configured) return;
    api
      .whatsappMessages()
      .then(setMessages)
      .catch(() => undefined);
  }, [status?.configured]);

  const desconectarWeb = async () => {
    if (!window.confirm('Desconectar o WhatsApp da loja? O MaisPedidos para de receber e enviar mensagens.')) return;
    setDesconectando(true);
    setError('');
    try {
      setStatus(await api.disconnectWhatsAppWeb());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desconectar.');
    } finally {
      setDesconectando(false);
    }
  };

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
          const signupEvent = readSignupEvent(event.origin, event.data);
          if (!signupEvent) return;
          cleanup();
          if (signupEvent.kind === 'done') resolve(signupEvent.session);
          else reject(new Error(signupEvent.message));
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
            // Embedded Signup v4: os produtos vêm da configuração criada no painel da Meta.
            extras: { setup: {} }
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
          <p className="eyebrow">WhatsApp</p>
          <h1>Conversas do delivery</h1>
          <span>
            {status?.provider === 'web'
              ? 'Conectado como no WhatsApp Web: as mensagens da loja chegam e saem por aqui.'
              : status?.provider === 'meta'
                ? 'Conectado pela API oficial da Meta.'
                : 'Conecte o WhatsApp da loja pelo QR Code, pelo número ou pela API oficial da Meta.'}
          </span>
        </div>
        <button type="button" className="button secondary whatsapp-web-link" onClick={abrirWhatsAppWeb}>
          Abrir WhatsApp Web
        </button>
      </header>

      {loading && <div className="whatsapp-state">Carregando integração...</div>}
      {!loading && status && !status.configured && (
        <div className="wa-abas" role="tablist" aria-label="Como conectar o WhatsApp">
          {(
            [
              ['qr', 'QR Code'],
              ['numero', 'Número de celular'],
              ['meta', 'API oficial da Meta']
            ] as [Aba, string][]
          ).map(([id, rotulo]) => (
            <button key={id} type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)}>
              {rotulo}
            </button>
          ))}
        </div>
      )}
      {!loading && status && !status.configured && aba !== 'meta' && (
        <WhatsAppWebConnect metodo={aba} status={status} onStatus={setStatus} />
      )}
      {!loading && status && !status.configured && aba === 'meta' && (
        <div className="whatsapp-setup">
          <div className="whatsapp-mark" aria-hidden="true">
            WA
          </div>
          <div>
            <h2>Conecte seu WhatsApp Business</h2>
            <p>
              Autorize o MaisPedidos pelo ambiente seguro da Meta. Você continuará nesta tela durante todo o processo.
              Depois, cadastre uma forma de pagamento no WhatsApp Manager: a Meta exige para concluir a conexão.
            </p>
          </div>
          <div className="whatsapp-benefits">
            <span>✓ Conexão oficial</span>
            <span>✓ Sem risco de bloqueio por envio</span>
            <span>✓ Campanhas e modelos aprovados</span>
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
                <i className={webStatus === 'reconectando' ? 'is-reconectando' : ''} />
                <strong>{status.verifiedName || 'WhatsApp conectado'}</strong>
              </div>
              <small>
                {status.displayPhoneNumber
                  ? `+${status.displayPhoneNumber.replace(/^\+/, '')}`
                  : `Phone ID ${status.phoneNumberId}`}
                {status.provider === 'web' && (webStatus === 'reconectando' ? ' · reconectando…' : ' · WhatsApp Web')}
              </small>
              {status.provider === 'web' && (
                <button
                  type="button"
                  className="wa-desconectar"
                  onClick={() => void desconectarWeb()}
                  disabled={desconectando}
                >
                  {desconectando ? 'Desconectando…' : 'Desconectar'}
                </button>
              )}
            </header>
            <div className="whatsapp-messages" aria-live="polite">
              {lista.length === 0 && (
                <div className="whatsapp-empty">
                  <strong>Nenhuma conversa ainda</strong>
                  <span>As mensagens recebidas pelo WhatsApp da loja aparecem aqui.</span>
                </div>
              )}
              {lista.map((message) => (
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
                  <span>{STATUS[message.status] ?? message.status}</span>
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
