import { FormEvent, useState } from 'react';
import { Button, Field } from '../ui';
import { securityApi, TwoFactorError, type TwoFactorLoginResult } from '../../services/api/security';

/**
 * Segunda etapa do login: o código de 6 dígitos do aplicativo autenticador ou um
 * código de recuperação. O desafio vale 5 minutos; se acabar, volta para a senha.
 */
export function TwoFactorLoginStep({
  challenge,
  onSuccess,
  onRestart
}: {
  challenge: string;
  onSuccess: (result: TwoFactorLoginResult) => void;
  onRestart: (message: string) => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get('code') ?? '').trim();
    if (!code) return setError(recovery ? 'Digite um código de recuperação.' : 'Digite o código de 6 dígitos.');
    setLoading(true);
    setError('');
    try {
      onSuccess(await securityApi.loginTwoFactor(challenge, code));
    } catch (reason) {
      if (reason instanceof TwoFactorError && reason.restart) return onRestart(reason.message);
      setError(reason instanceof Error ? reason.message : 'Não foi possível conferir o código.');
      form.reset();
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="auth-box auth-two-factor" onSubmit={submit}>
      <p className="eyebrow">Verificação em duas etapas</p>
      <h1>{recovery ? 'Use um código de recuperação.' : 'Digite o código do aplicativo.'}</h1>
      <p className="auth-two-factor-hint">
        {recovery
          ? 'Use um dos códigos que você guardou ao ativar a verificação. Cada código vale uma vez só.'
          : 'Abra o aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy…) e digite o código de 6 dígitos do MaisPedidos.'}
      </p>
      {recovery ? (
        <Field
          key="recovery"
          label="Código de recuperação"
          name="code"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          placeholder="abcde-fghjk"
          maxLength={14}
          autoFocus
        />
      ) : (
        <Field
          key="totp"
          label="Código de 6 dígitos"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          required
          placeholder="000000"
          maxLength={7}
          autoFocus
        />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" disabled={loading}>
        {loading ? 'Conferindo...' : 'Entrar'}
      </Button>
      <div className="auth-two-factor-links">
        <button
          type="button"
          onClick={() => {
            setRecovery((current) => !current);
            setError('');
          }}
        >
          {recovery ? 'Usar o código do aplicativo' : 'Perdi o celular: usar código de recuperação'}
        </button>
        <button type="button" onClick={() => onRestart('')}>
          Voltar
        </button>
      </div>
      <p className="auth-two-factor-help">
        Sem o celular e sem os códigos? Fale com o suporte para confirmar sua identidade e desativar a verificação.
      </p>
    </form>
  );
}
