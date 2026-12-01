import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';

type State = 'checking' | 'off' | 'on' | 'busy' | 'denied' | 'unsupported' | 'ios-install';

const flagKey = (token: string) => `deliverydq:aviso-celular:${token}`;

/** Chave pública (base64url) no formato que o navegador pede. */
function keyBytes(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;

function initialState(): State {
  const supported =
    window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // No iPhone, o aviso só funciona com o site adicionado à Tela de Início (iOS 16.4 ou mais novo).
  if (!supported) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return 'checking';
}

/**
 * "Avisar no celular": o cliente recebe uma notificação a cada etapa do pedido, mesmo com a página fechada,
 * sem depender do WhatsApp. Usa o Web Push do navegador (o service worker mostra o aviso).
 */
export function AvisoNoCelular({ token }: { token: string }) {
  const [state, setState] = useState<State>(initialState);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (state !== 'checking') return;
    let on = false;
    try {
      on = window.localStorage.getItem(flagKey(token)) === '1';
    } catch {
      on = false;
    }
    void navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setState(on && subscription ? 'on' : 'off'))
      .catch(() => setState('off'));
  }, [state, token]);

  const enable = async () => {
    setState('busy');
    setMessage('');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const { publicKey } = await api.pushPublicKey();
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(publicKey)
        }));
      await api.subscribeOrderPush(token, subscription.toJSON());
      try {
        window.localStorage.setItem(flagKey(token), '1');
      } catch {
        // sem armazenamento: o aviso continua ligado no servidor
      }
      setState('on');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível ligar o aviso neste celular.');
      setState('off');
    }
  };

  const disable = async () => {
    setState('busy');
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) await api.unsubscribeOrderPush(token, subscription.endpoint);
      window.localStorage.removeItem(flagKey(token));
    } catch {
      // segue: no pior caso o aviso para sozinho quando o pedido termina
    }
    setState('off');
  };

  if (state === 'unsupported' || state === 'checking') return null;
  return (
    <div className="storefront-push">
      {state === 'on' ? (
        <>
          <strong>🔔 Avisos ligados neste celular</strong>
          <small>Você recebe uma notificação a cada etapa do pedido, mesmo com esta página fechada.</small>
          <button type="button" className="is-link" onClick={() => void disable()}>
            Desligar avisos
          </button>
        </>
      ) : state === 'denied' ? (
        <small>
          As notificações deste site estão bloqueadas no navegador. Para receber os avisos, libere em Configurações do
          navegador → Notificações.
        </small>
      ) : state === 'ios-install' ? (
        <small>
          No iPhone: toque em Compartilhar → <b>Adicionar à Tela de Início</b> e abra o pedido por lá para receber
          avisos no celular.
        </small>
      ) : (
        <>
          <button type="button" disabled={state === 'busy'} onClick={() => void enable()}>
            🔔 {state === 'busy' ? 'Ligando…' : 'Avisar no celular'}
          </button>
          <small>Receba uma notificação a cada etapa do pedido, sem precisar deixar esta página aberta.</small>
        </>
      )}
      {message && <small role="alert">{message}</small>}
    </div>
  );
}
