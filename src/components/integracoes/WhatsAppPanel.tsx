import { useEffect, useState } from 'react';
import { ATENDENTE_IA } from '../../config/recursos';
import { api } from '../../services/api/client';
import type { WhatsAppStatus } from '../../types';
import { readSignupEvent, type SignupSession } from '../../utils/whatsappSignup';
import { Icon } from '../Icon';
import { abrirWhatsAppWeb } from '../ui';
import { WhatsAppWebConnect, type MetodoWeb } from './WhatsAppWebConnect';

type Aba = MetodoWeb | 'meta';
/** Enquanto a conexão está em andamento (QR, código, reconexão), a tela confere o estado a cada 2 segundos. */
const ACOMPANHAR: string[] = ['iniciando', 'qr', 'codigo', 'reconectando'];

/** O que depende desta conexão: aparece no cartão para a pessoa saber por que manter conectado. */
const USOS = [
  ATENDENTE_IA ? 'Atendente de IA respondendo os clientes' : 'Respostas automáticas às perguntas dos clientes',
  'Avisos do pedido para o cliente (aceito, saiu para entrega…)',
  'Resumo do dia e cancelamentos do Dante para o responsável',
  'Códigos de login em duas etapas e de confirmação de número'
];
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
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const [aba, setAba] = useState<Aba>('qr');
  const [desconectando, setDesconectando] = useState(false);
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

  const desconectarWeb = async () => {
    if (!window.confirm('Desconectar o WhatsApp da loja? O Delivery das Quebradas para de receber e enviar mensagens.')) return;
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
    Promise.all([api.whatsappStatus(), api.whatsappSignupConfig()])
      .then(([nextStatus, nextSignup]) => {
        if (active) {
          setStatus(nextStatus);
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

  return (
    <section className="whatsapp-panel">
      <header className="whatsapp-header">
        <div>
          <p className="eyebrow">WhatsApp</p>
          <h1>Conexão do WhatsApp</h1>
          <span>
            {status?.configured
              ? 'O WhatsApp da loja está ligado ao sistema. Para conversar, use a aba WhatsApp lá em cima.'
              : 'Conecte o WhatsApp da loja pelo QR Code, pelo número ou pela API oficial da Meta.'}
          </span>
        </div>
        <button type="button" className="button secondary whatsapp-web-link" onClick={abrirWhatsAppWeb}>
          Abrir WhatsApp Web
        </button>
      </header>

      {loading && <div className="whatsapp-state ui-loading">Carregando integração...</div>}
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
              Autorize o Delivery das Quebradas pelo ambiente seguro da Meta. Você continuará nesta tela durante todo o processo.
              Depois, cadastre uma forma de pagamento no WhatsApp Manager: a Meta exige para concluir a conexão.
            </p>
          </div>
          <div className="whatsapp-benefits">
            <span>
              <Icon name="check" /> Conexão oficial
            </span>
            <span>
              <Icon name="check" /> Sem risco de bloqueio por envio
            </span>
            <span>
              <Icon name="check" /> Campanhas e modelos aprovados
            </span>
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
        <div className="wa-conexao">
          <div className="wa-conexao-topo">
            <span
              className={`wa-conexao-ponto${webStatus === 'reconectando' ? ' is-reconectando' : ''}`}
              aria-hidden="true"
            />
            <div>
              <strong>{webStatus === 'reconectando' ? 'Reconectando…' : 'Conectado'}</strong>
              <small>
                {status.verifiedName ? `${status.verifiedName} · ` : ''}
                {status.displayPhoneNumber
                  ? `+${status.displayPhoneNumber.replace(/^\+/, '')}`
                  : `Phone ID ${status.phoneNumberId}`}
                {status.provider === 'web' ? ' · pelo QR Code ou número' : ' · API oficial da Meta'}
              </small>
            </div>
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
          </div>
          <div className="wa-conexao-usos">
            <span>Esta conexão é usada para:</span>
            <ul>
              {USOS.map((uso) => (
                <li key={uso}>
                  <Icon name="check" />
                  {uso}
                </li>
              ))}
            </ul>
          </div>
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
