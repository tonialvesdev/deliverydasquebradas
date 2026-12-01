import { FormEvent, useEffect, useState } from 'react';
import { Button, Field } from '../ui';
import {
  securityApi,
  TwoFactorError,
  type TwoFactorChallenge,
  type TwoFactorLoginResult
} from '../../services/api/security';

type Mode = 'totp' | 'whatsapp' | 'recovery';

const RESEND_SECONDS = 60;

/**
 * Segunda etapa do login: o código do aplicativo autenticador, o código mandado no WhatsApp
 * ou um código de recuperação. O desafio vale 5 minutos; se acabar, volta para a senha.
 */
export function TwoFactorLoginStep({
  challenge,
  info,
  onSuccess,
  onRestart
}: {
  challenge: string;
  info?: TwoFactorChallenge | null;
  onSuccess: (result: TwoFactorLoginResult) => void;
  onRestart: (message: string) => void;
}) {
  const methods = info?.methods ?? { totp: true, whatsapp: false, whatsappPhone: '' };
  const [mode, setMode] = useState<Mode>(methods.whatsapp && !methods.totp ? 'whatsapp' : 'totp');
  const [error, setError] = useState(info?.whatsappError ?? '');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState(info?.whatsappSent ?? '');
  const [wait, setWait] = useState(info?.whatsappSent ? RESEND_SECONDS : 0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((current) => current - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function sendWhatsapp() {
    setSending(true);
    setError('');
    try {
      const result = await securityApi.loginWhatsappCode(challenge);
      setSentTo(result.phone);
      setWait(RESEND_SECONDS);
    } catch (reason) {
      if (reason instanceof TwoFactorError && reason.restart) return onRestart(reason.message);
      setError(reason instanceof Error ? reason.message : 'Não foi possível mandar o código.');
    } finally {
      setSending(false);
    }
  }

  function choose(next: Mode) {
    setMode(next);
    setError('');
    // Ao escolher o WhatsApp pela primeira vez, o código sai na hora.
    if (next === 'whatsapp' && !sentTo && !sending) void sendWhatsapp();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get('code') ?? '').trim();
    if (!code)
      return setError(mode === 'recovery' ? 'Digite um código de recuperação.' : 'Digite o código de 6 dígitos.');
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

  const title =
    mode === 'recovery'
      ? 'Use um código de recuperação.'
      : mode === 'whatsapp'
        ? 'Digite o código do WhatsApp.'
        : 'Digite o código do aplicativo.';
  const hint =
    mode === 'recovery'
      ? 'Use um dos códigos que você guardou ao ativar a verificação. Cada código vale uma vez só.'
      : mode === 'whatsapp'
        ? sentTo
          ? `Mandamos um código de 6 dígitos para o WhatsApp ${sentTo}. Ele vale por 5 minutos.`
          : sending
            ? 'Mandando o código para o seu WhatsApp…'
            : `Vamos mandar um código de 6 dígitos para o WhatsApp ${methods.whatsappPhone}.`
        : 'Abra o aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy…) e digite o código de 6 dígitos do Delivery das Quebradas.';

  return (
    <form className="auth-box auth-two-factor" onSubmit={submit}>
      <p className="eyebrow">Verificação em duas etapas</p>
      <h1>{title}</h1>
      <p className="auth-two-factor-hint">{hint}</p>
      {mode === 'recovery' ? (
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
          key={mode}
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
        {mode === 'whatsapp' && (
          <button type="button" disabled={sending || wait > 0} onClick={() => void sendWhatsapp()}>
            {sending
              ? 'Mandando…'
              : wait > 0
                ? `Reenviar código (${wait}s)`
                : sentTo
                  ? 'Reenviar código'
                  : 'Mandar código'}
          </button>
        )}
        {mode !== 'whatsapp' && methods.whatsapp && (
          <button type="button" onClick={() => choose('whatsapp')}>
            Receber código no WhatsApp
          </button>
        )}
        {mode !== 'totp' && methods.totp && (
          <button type="button" onClick={() => choose('totp')}>
            Usar o código do aplicativo
          </button>
        )}
        {mode !== 'recovery' && (
          <button type="button" onClick={() => choose('recovery')}>
            Perdi o celular: usar código de recuperação
          </button>
        )}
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
