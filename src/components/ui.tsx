import { WHATSAPP } from '../config/recursos';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { ThemeToggle } from './ThemeToggle';
import { LogoSimbolo } from './LogoSimbolo';

/** Logo do sistema: o símbolo vai desenhado dentro da tela (não como arquivo), então nunca fica um antigo guardado. */
export const Logo = () => (
  <div className="logo">
    <span aria-hidden="true">
      <LogoSimbolo />
    </span>
    <strong className="logo-name">
      Delivery <b>das Quebradas</b>
    </strong>
  </div>
);

/** Selo das telas de exemplo das páginas públicas: nomes, pedidos e números ali não são de nenhuma loja. */
export const IllustrativeTag = () => <span className="illustrative-tag">Exemplo ilustrativo</span>;

/** O navegador está com internet? Atualiza sozinho quando a conexão cai ou volta. */
function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/**
 * WhatsApp Web: no app instalado abre dentro do próprio app (aba WhatsApp, ao lado do sistema).
 * No navegador abre numa aba nova: o WhatsApp não deixa a página dele ser embutida em outro site.
 */
export function abrirWhatsAppWeb() {
  if (window.deliverydqDesktop?.abrirWhatsApp) window.deliverydqDesktop.abrirWhatsApp();
  else window.open('https://web.whatsapp.com/', '_blank', 'noopener,noreferrer');
}

/**
 * Barra superior do painel: onde a pessoa está (loja / tela), a situação da conexão, o tema e os avisos.
 * No celular traz o botão do menu, que assim fica no mesmo lugar em todas as telas.
 */
export function AppBar({
  store,
  screen,
  onMenu,
  menuOpen = false,
  children
}: {
  store: string;
  screen?: string;
  /** Abre e fecha o menu lateral no celular. Sem ela, o botão não aparece (ex.: tela da conta). */
  onMenu?: () => void;
  menuOpen?: boolean;
  children?: ReactNode;
}) {
  const online = useOnline();
  return (
    <div className="window-chrome is-app">
      {onMenu && (
        <button
          type="button"
          className="window-menu"
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={menuOpen}
          aria-controls="dashboard-nav"
          onClick={onMenu}
        >
          <Icon name={menuOpen ? 'close' : 'menu'} />
        </button>
      )}
      <div className="window-title">
        <strong>{store}</strong>
        {screen && (
          <>
            <b aria-hidden="true">/</b>
            <span>{screen}</span>
          </>
        )}
      </div>
      {WHATSAPP && (
      <button
        type="button"
        className="window-whatsapp"
        onClick={abrirWhatsAppWeb}
        title={
          window.deliverydqDesktop?.abrirWhatsApp
            ? 'Abrir o WhatsApp Web aqui no app'
            : 'Abrir o WhatsApp Web numa aba nova'
        }
      >
        <Icon name="chat" />
        <span>WhatsApp</span>
      </button>
      )}
      <div className="window-end">
        {/* aria-live (e não role="status"): as telas já têm o seu próprio aviso de status, e ele é único. */}
        <span className={`window-status${online ? '' : ' is-offline'}`} aria-live="polite">
          {online ? 'Online' : 'Sem internet'}
        </span>
        <ThemeToggle />
        {children}
      </div>
    </div>
  );
}

export function WindowChrome({
  title = 'Delivery das Quebradas',
  context,
  themeToggle = false,
  children
}: {
  title?: string;
  context?: string;
  themeToggle?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="window-chrome">
      <div className="window-lights" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="window-title" aria-hidden="true">
        <span className="window-app-dot" />
        {title}
        <b>/</b>
        {context || 'Início'}
      </div>
      <div className="window-end">
        <span className="window-status" aria-hidden="true">
          Sistema online
        </span>
        {themeToggle && <ThemeToggle />}
        {children}
      </div>
    </div>
  );
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean };

export function Button({ children, secondary = false, ...props }: ButtonProps) {
  return (
    <button className={`button ${secondary ? 'secondary' : ''}`} {...props}>
      {children}
    </button>
  );
}

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string };

/**
 * Campo de texto com rótulo.
 * Campos de senha ganham o botão de mostrar/ocultar, que é o que mais falta em
 * formulário de login no celular.
 */
export function Field({ label, type = 'text', id, ...props }: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword && revealed ? 'text' : type;

  return (
    <label className="field" htmlFor={inputId}>
      <span>{label}</span>
      <span className={isPassword ? 'field-control has-toggle' : 'field-control'}>
        <input id={inputId} type={inputType} {...props} />
        {isPassword && (
          <button
            type="button"
            className="field-toggle"
            aria-pressed={revealed}
            aria-label={revealed ? 'Ocultar senha' : 'Mostrar senha'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault();
              setRevealed((current) => !current);
            }}
          >
            {revealed ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
      </span>
    </label>
  );
}

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>{children}</section>
);

/**
 * Carregamento de lista: linhas-esqueleto no formato do conteúdo que vem.
 * O texto continua lá para leitor de tela, só não aparece.
 */
export function LoadingRows({ label = 'Carregando…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="loading-rows" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div className="loading-row" key={index} aria-hidden="true">
          <span className="skeleton loading-row-mark" />
          <span className="loading-row-text">
            <span className="skeleton" />
            <span className="skeleton" />
          </span>
        </div>
      ))}
    </div>
  );
}
