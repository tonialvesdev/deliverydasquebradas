import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ThemeToggle } from './ThemeToggle';

export const Logo = () => (
  <div className="logo">
    <span aria-hidden="true">+</span> MaisPedido <b>AI</b>
  </div>
);

export function WindowChrome({ title = 'MaisPedido AI', context, themeToggle = false, children }: { title?: string; context?: string; themeToggle?: boolean; children?: ReactNode }) {
  return (
    <div className="window-chrome">
      <div className="window-lights" aria-hidden="true"><i /><i /><i /></div>
      <div className="window-title" aria-hidden="true"><span className="window-app-dot" />{title}<b>/</b>{context || 'Início'}</div>
      <div className="window-end">
        <span className="window-status" aria-hidden="true">Sistema online</span>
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
