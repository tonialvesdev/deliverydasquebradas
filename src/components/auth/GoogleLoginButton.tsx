import { useEffect, useRef, useState } from 'react';

/** Partes da biblioteca do Google (Google Identity Services) que o botão usa. */
interface GoogleId {
  initialize: (config: {
    client_id: string;
    callback: (resposta: { credential?: string }) => void;
    ux_mode?: 'popup';
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (elemento: HTMLElement, opcoes: Record<string, string | number>) => void;
}
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

const SCRIPT = 'https://accounts.google.com/gsi/client';
let carregando: Promise<GoogleId> | null = null;

function carregarGoogle(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  carregando ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () =>
      window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('sem Google'));
    script.onerror = () => {
      carregando = null;
      reject(new Error('sem Google'));
    };
    document.head.appendChild(script);
  });
  return carregando;
}

/**
 * Botão "Fazer login com o Google". Devolve o ID token (credential) para o servidor conferir.
 * Fica de fora no app desktop: o Google recusa o login dentro de janelas de aplicativo (Electron).
 */
export function GoogleLoginButton({
  clientId,
  onCredential,
  disabled = false
}: {
  clientId: string;
  onCredential: (credential: string) => void;
  disabled?: boolean;
}) {
  const alvo = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let ativo = true;
    carregarGoogle()
      .then((google) => {
        if (!ativo || !alvo.current) return;
        google.initialize({
          client_id: clientId,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: (resposta) => {
            if (resposta.credential) callback.current(resposta.credential);
          }
        });
        const largura = Math.min(400, Math.max(200, Math.round(alvo.current.getBoundingClientRect().width)));
        google.renderButton(alvo.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'pt-BR',
          width: largura
        });
      })
      .catch(() => ativo && setFalhou(true));
    return () => {
      ativo = false;
    };
  }, [clientId]);

  if (falhou) return null;
  return (
    <div className="google-login" aria-busy={disabled || undefined}>
      <div className="google-login-divisor">
        <span>ou</span>
      </div>
      <div
        ref={alvo}
        className="google-login-botao"
        style={disabled ? { pointerEvents: 'none', opacity: 0.6 } : undefined}
      />
    </div>
  );
}
