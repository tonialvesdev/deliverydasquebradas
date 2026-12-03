import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../config/conta';
import { Button, Field, Logo } from '../components/ui';
import { api } from '../services/api/client';
import { useAppSession } from '../context/session';
import {
  setAfterSignIn,
  setSignupBusinessName,
  clearSessionExpired,
  wasSessionExpired
} from '../services/session/store';
import { removeStoredValue, saveStoredValue } from '../components/pdv/storage';
import { TwoFactorLoginStep } from '../components/auth/TwoFactorLoginStep';
import { isTwoFactorChallenge, type TwoFactorChallenge } from '../services/api/security';
import { GoogleLoginButton } from '../components/auth/GoogleLoginButton';
import { linkConsultor } from '../config/empresa';
import { returnPath, voltarParaOutroApp } from '../utils/returnPath';
import { VitrineDaCentral, VitrineDoGestor } from './entrada/Vitrines';
import './entrada/entrada.css';

type OpcoesLogin = { cadastroAberto: boolean; googleClientId: string | null };

const REMEMBERED_LOGIN_KEY = 'deliverydq.remembered-login';

type RememberedLogin = {
  email: string;
};

function readRememberedLogin(): RememberedLogin | null {
  try {
    const value = window.localStorage.getItem(REMEMBERED_LOGIN_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<RememberedLogin>;
    return typeof parsed.email === 'string' ? { email: parsed.email } : null;
  } catch {
    window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
    return null;
  }
}

/** Link interno: no gestor é uma rota do app; na Central (outro pacote) é um endereço comum. */
function Rota({
  para,
  central,
  className,
  children
}: {
  para: string;
  central: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return central ? (
    <a className={className} href={para}>
      {children}
    </a>
  ) : (
    <Link className={className} to={para}>
      {children}
    </Link>
  );
}

/**
 * Tela de entrada. O gestor (lojista) e a Central DDQ (equipe) usam a mesma lógica de entrar (senha, verificação em
 * duas etapas, lembrar o e-mail), cada um com a sua cara: `variante` escolhe qual.
 */
export function Auth({ mode, variante = 'gestor' }: { mode: 'login' | 'register'; variante?: 'gestor' | 'central' }) {
  const central = variante === 'central';
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAppSession();
  /** Depois de entrar: a tela que a pessoa tentou abrir (ex.: o link do lembrete do plano) ou o painel. */
  const [afterLogin] = useState(() =>
    central ? '/' : (returnPath(location.state) ?? voltarParaOutroApp(location.search) ?? '/dashboard')
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const register = mode === 'register';
  // Abertura (index.html): a tela de entrar já está montada, a comanda é destacada.
  useEffect(() => {
    if (!register) window.deliverydqAbertura?.pronto('login');
  }, [register]);
  const [rememberedLogin] = useState<RememberedLogin | null>(() => (register ? null : readRememberedLogin()));
  const [rememberLogin, setRememberLogin] = useState(() => Boolean(rememberedLogin));
  // Conta com verificação em duas etapas: a senha certa devolve um desafio e a tela pede o código.
  const [challenge, setChallenge] = useState('');
  const [challengeInfo, setChallengeInfo] = useState<TwoFactorChallenge | null>(null);
  // Cadastro aberto e login com o Google vêm do servidor. Até chegarem, nenhum dos dois aparece.
  const [opcoes, setOpcoes] = useState<OpcoesLogin | null>(null);
  useEffect(() => {
    let ativo = true;
    api
      .authOptions()
      .then((resposta) => ativo && setOpcoes(resposta))
      .catch(() => ativo && setOpcoes({ cadastroAberto: false, googleClientId: null }));
    return () => {
      ativo = false;
    };
  }, []);
  const cadastroFechado = opcoes?.cadastroAberto === false;
  // No app desktop o Google recusa o login dentro da janela do aplicativo: lá o botão não aparece.
  const googleClientId = !register && !central && !window.deliverydqDesktop ? opcoes?.googleClientId : null;

  async function entrarComGoogle(credential: string) {
    setLoading(true);
    setError('');
    try {
      const result: unknown = await api.loginGoogle(credential);
      if (isTwoFactorChallenge(result)) {
        setChallengeInfo(result);
        return setChallenge(result.challenge);
      }
      const session = result as Awaited<ReturnType<typeof api.login>>;
      clearSessionExpired();
      setAfterSignIn(afterLogin);
      signIn({ ...session.user, token: session.token });
      navigate(afterLogin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocorreu um erro.');
    } finally {
      setLoading(false);
    }
  }

  // "expired" cobre tanto o redirect do guard quanto o 401 que chega depois do
  // formulário já estar na tela — nos dois casos o usuário precisa entender o motivo.
  const reason = (location.state as { reason?: string } | null)?.reason;
  // Mensagem vinda de outra tela (ex.: "Senha alterada" depois da redefinição).
  const passedNotice = (location.state as { notice?: string } | null)?.notice;
  const [notice] = useState(() =>
    reason === 'expired' || wasSessionExpired() ? 'expired' : reason === 'auth' ? 'auth' : ''
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result: unknown = register
        ? await api.register(data as Record<string, string>)
        : await api.login(String(data.email), String(data.password));
      if (!register) {
        // Lembrar o e-mail é conveniência: se o navegador não deixar gravar, o login segue.
        if (rememberLogin) saveStoredValue(REMEMBERED_LOGIN_KEY, { email: String(data.email) });
        else removeStoredValue(REMEMBERED_LOGIN_KEY);
      }
      if (isTwoFactorChallenge(result)) {
        setChallengeInfo(result);
        return setChallenge(result.challenge);
      }
      const session = result as Awaited<ReturnType<typeof api.login>>;
      clearSessionExpired();
      setAfterSignIn(register ? '/onboarding' : afterLogin);
      if (register) setSignupBusinessName(String(data.businessName ?? ''));
      signIn({ ...session.user, token: session.token });
      navigate(register ? '/onboarding' : afterLogin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocorreu um erro.');
    } finally {
      setLoading(false);
    }
  }

  const noticeText =
    notice === 'expired'
      ? 'Sua sessão expirou por segurança. Entre novamente para continuar de onde parou.'
      : notice === 'auth'
        ? 'Entre na sua conta para continuar.'
        : (passedNotice ?? '');

  return (
    <main className={`entrada entrada-${variante}`}>
      <section className="entrada-lado">
        {central ? (
          <span className="entrada-marca">
            <img src="/central-48.png" alt="" width={40} height={40} />
            <span>
              <strong>
                Central <b>DDQ</b>
              </strong>
              <small>Equipe do Delivery das Quebradas</small>
            </span>
          </span>
        ) : (
          <Link className="entrada-marca" to="/">
            <Logo />
          </Link>
        )}
        {challenge ? (
          <TwoFactorLoginStep
            challenge={challenge}
            info={challengeInfo}
            onSuccess={(result) => {
              clearSessionExpired();
              setAfterSignIn(afterLogin);
              signIn({ ...result.user, token: result.token });
              navigate(afterLogin);
            }}
            onRestart={(message) => {
              setChallenge('');
              setError(message);
            }}
          />
        ) : register && cadastroFechado ? (
          <div className="auth-box">
            <p className="eyebrow">Acesso ao Delivery das Quebradas</p>
            <h1>Sua conta é criada pelo nosso consultor.</h1>
            <p className="auth-closed-text">
              Fale com ele pelo WhatsApp: ele cria seu acesso, te passa uma senha provisória e você troca pela sua
              depois de entrar.
            </p>
            <a className="button" href={linkConsultor()} target="_blank" rel="noopener noreferrer">
              Falar com um consultor
            </a>
            <p className="auth-switch">
              Já recebeu seu acesso? <Link to="/login">Entrar</Link>
            </p>
          </div>
        ) : (
          <form className="auth-box" onSubmit={submit}>
            <h1>
              {register ? 'Crie a conta da sua loja.' : central ? 'Entrar na Central' : 'Entrar no gestor de pedidos'}
            </h1>
            {!register && (
              <p className="entrada-sub">
                {central
                  ? 'Use a sua conta da equipe. Quem é administrador confirma com o código do celular.'
                  : 'Use o e-mail e a senha da sua loja.'}
              </p>
            )}
            {!register && noticeText && (
              <p className="notice" role="status">
                {noticeText}
              </p>
            )}
            <Field
              label="Email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder={central ? 'voce@deliverydasquebradas.com.br' : 'voce@sualoja.com.br'}
              defaultValue={rememberedLogin?.email}
            />
            {register && (
              <>
                <Field label="Nome" name="name" autoComplete="name" required placeholder="Seu nome" />
                <Field
                  label="Nome do estabelecimento"
                  name="businessName"
                  autoComplete="organization"
                  required
                  placeholder="Ex.: Burger House"
                />
              </>
            )}
            <Field
              label="Senha"
              name="password"
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              required
              minLength={MIN_PASSWORD_LENGTH}
              placeholder={PASSWORD_HINT}
            />
            {!register && (
              <Rota central={central} className="auth-forgot" para="/esqueci-senha">
                Esqueci minha senha
              </Rota>
            )}
            {!register && (
              <label className="auth-remember">
                <input
                  type="checkbox"
                  checked={rememberLogin}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setRememberLogin(checked);
                    if (!checked) removeStoredValue(REMEMBERED_LOGIN_KEY);
                  }}
                />
                <span>
                  <strong>Lembrar meus dados</strong>
                  <small>Preencher somente o e-mail neste dispositivo</small>
                </span>
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={loading}>
              {loading ? 'Entrando…' : register ? 'Criar conta' : central ? 'Entrar na Central' : 'Entrar'}
            </Button>
            {googleClientId && (
              <GoogleLoginButton clientId={googleClientId} onCredential={entrarComGoogle} disabled={loading} />
            )}
            {opcoes &&
              !central &&
              (register ? (
                <p className="auth-switch">
                  Já possui conta? <Link to="/login">Entrar</Link>
                </p>
              ) : cadastroFechado ? (
                <p className="auth-switch">
                  Ainda não é cliente?{' '}
                  <a href={linkConsultor()} target="_blank" rel="noopener noreferrer">
                    Fale com um consultor
                  </a>
                </p>
              ) : (
                <p className="auth-switch">
                  Ainda não tem uma conta? <Link to="/cadastro">Criar conta</Link>
                </p>
              ))}
          </form>
        )}
        <p className="auth-legal">
          Ao continuar, você concorda com os{' '}
          <Rota central={central} para="/termos">
            Termos de uso
          </Rota>{' '}
          e a{' '}
          <Rota central={central} para="/privacidade">
            Política de privacidade
          </Rota>
          .
        </p>
      </section>
      {central ? <VitrineDaCentral /> : <VitrineDoGestor />}
    </main>
  );
}
