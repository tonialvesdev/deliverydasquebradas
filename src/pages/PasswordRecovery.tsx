import { FormEvent, useEffect, useRef, useState } from 'react';
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../config/conta';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { Button, Field, Logo } from '../components/ui';
import { contatoSuporte } from '../config/empresa';
import { api } from '../services/api/client';

/** "Esqueci minha senha": envia o link por e-mail (ou orienta a falar com o suporte). */
export function ForgotPassword() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ emailSent: boolean; message: string } | null>(null);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') ?? '');
    setLoading(true);
    setError('');
    try {
      setResult(await api.forgotPassword(email));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar o link.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth auth-split auth-single">
      <section className="auth-side">
        <Link className="auth-home" to="/">
          <Logo />
        </Link>
        <form className="auth-box" onSubmit={submit}>
          <p className="eyebrow">Recuperar acesso</p>
          <h1>Esqueceu a senha?</h1>
          {result ? (
            <>
              <p className={result.emailSent ? 'notice' : 'notice is-warning'} role="status">
                {result.message}
              </p>
              {!result.emailSent && (
                <p className="auth-help">Fale com {contatoSuporte()} e peça o link de redefinição.</p>
              )}
            </>
          ) : (
            <>
              <p className="auth-help">
                Informe o e-mail da sua conta. Enviaremos um link para você criar uma senha nova.
              </p>
              <Field
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="voce@negocio.com"
              />
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={loading}>
                {loading ? 'Enviando…' : 'Enviar link'}
              </Button>
            </>
          )}
          <p className="auth-switch">
            <Link to="/login">Voltar para o login</Link>
          </p>
        </form>
      </section>
    </main>
  );
}

/** Página aberta pelo link: cria a senha nova. */
export function ResetPassword() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  // Link de convite da equipe: o funcionário cria a primeira senha.
  const invite = new URLSearchParams(useLocation().search).get('convite') === '1';
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    if (password !== String(data.get('confirm') ?? '')) return setError('As duas senhas não são iguais.');
    setLoading(true);
    setError('');
    try {
      const { message } = await api.resetPassword(token, password);
      navigate('/login', { replace: true, state: { notice: message } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível alterar a senha.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth auth-split auth-single">
      <section className="auth-side">
        <Link className="auth-home" to="/">
          <Logo />
        </Link>
        <form className="auth-box" onSubmit={submit}>
          <p className="eyebrow">{invite ? 'Bem-vindo à equipe' : 'Recuperar acesso'}</p>
          <h1>{invite ? 'Crie sua senha para entrar.' : 'Crie uma senha nova.'}</h1>
          <Field
            label="Senha nova"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            placeholder={PASSWORD_HINT}
          />
          <Field
            label="Repita a senha nova"
            name="confirm"
            type="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD_LENGTH}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" disabled={loading}>
            {loading ? 'Salvando…' : invite ? 'Criar senha' : 'Salvar senha nova'}
          </Button>
          <p className="auth-switch">
            <Link to="/esqueci-senha">Pedir outro link</Link>
          </p>
        </form>
      </section>
    </main>
  );
}

/** Página do link enviado por e-mail: confirma assim que abre. */
export function ConfirmEmail() {
  const { token = '' } = useParams();
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  // O link vale uma vez: nada de confirmar de novo se o React montar a tela duas vezes.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api
      .confirmEmail(token)
      .then((result) => setState({ ok: true, message: result.message }))
      .catch((reason) =>
        setState({ ok: false, message: reason instanceof Error ? reason.message : 'Não foi possível confirmar agora.' })
      );
  }, [token]);

  return (
    <main className="auth auth-split auth-single">
      <section className="auth-side">
        <Link className="auth-home" to="/">
          <Logo />
        </Link>
        <div className="auth-box">
          <p className="eyebrow">Confirmação de e-mail</p>
          <h1>{!state ? 'Confirmando…' : state.ok ? 'Tudo certo!' : 'Não deu para confirmar.'}</h1>
          {state && <p role={state.ok ? 'status' : 'alert'}>{state.message}</p>}
          {state && (
            <p className="auth-switch">
              <Link to="/dashboard">Abrir o painel</Link>
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
