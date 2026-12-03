import { EQUIPE_IA } from '../config/recursos';
import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from '../config/conta';
import { IllustrativeTag, Button, Field, Logo, WindowChrome } from '../components/ui';
import { api } from '../services/api/client';
import { useAppSession } from '../context/session';
import {
  setAfterSignIn,
  setSignupBusinessName,
  clearSessionExpired,
  wasSessionExpired
} from '../services/session/store';
import { Icon } from '../components/Icon';
import { removeStoredValue, saveStoredValue } from '../components/pdv/storage';
import { TwoFactorLoginStep } from '../components/auth/TwoFactorLoginStep';
import { isTwoFactorChallenge, type TwoFactorChallenge } from '../services/api/security';
import { GoogleLoginButton } from '../components/auth/GoogleLoginButton';
import { linkConsultor } from '../config/empresa';
import { returnPath, voltarParaOutroApp } from '../utils/returnPath';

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

const demoScenes = [
  { id: 'funnel', label: 'CRM · Funil' },
  { id: 'report', label: 'Relatórios · CRM' },
  ...(EQUIPE_IA
    ? ([
        { id: 'team', label: 'Equipe de IA' },
        { id: 'assistant', label: 'Leo · Vendas' }
      ] as const)
    : []),
  { id: 'diagnostic', label: 'Diagnóstico' },
  { id: 'orders', label: 'Pedidos' }
] as const;

type DemoScene = (typeof demoScenes)[number]['id'];
const previewAgents = [
  { id: 'bia', name: 'Bia', role: 'Marketing', live: false },
  { id: 'leo', name: 'Leo', role: 'Vendas', live: true },
  { id: 'nina', name: 'Nina', role: 'Fidelização', live: true },
  { id: 'max', name: 'Max', role: 'Tráfego', live: false },
  { id: 'lia', name: 'Lia', role: 'Criativos', live: true },
  { id: 'dante', name: 'Dante', role: 'Gestão', live: false },
  { id: 'bruno', name: 'Bruno', role: 'Financeiro', live: true }
] as const;

function AuthProductPreview() {
  const [scene, setScene] = useState<DemoScene>('funnel');
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setScene((current) => {
        const index = demoScenes.findIndex((item) => item.id === current);
        return demoScenes[(index + 1) % demoScenes.length].id;
      });
    }, 5600);
    return () => window.clearInterval(timer);
  }, [playing]);

  const selectScene = (next: DemoScene) => {
    setScene(next);
    setPlaying(false);
  };

  return (
    <section className="auth-preview" aria-label="Demonstração do Delivery das Quebradas">
      <div className="demo-heading">
        <p>Bem-vindo,</p>
        <h2>Delivery do Futuro</h2>
        <span>Inteligência prática para vender mais todos os dias.</span>
        <IllustrativeTag />
      </div>
      <div className="demo-player">
        <WindowChrome title="Delivery das Quebradas" context={demoScenes.find((item) => item.id === scene)?.label} />
        <div className="demo-screen" key={scene}>
          {scene === 'funnel' && (
            <div className="demo-funnel">
              <header>
                <strong>Funil · Pré-venda</strong>
                <span>
                  <Icon name="search" /> Buscar lead
                </span>
              </header>
              <main>
                {[
                  ['Entrada', '13'],
                  ['Contato iniciado', '6'],
                  ['Agendado', '6']
                ].map(([label, count]) => (
                  <section key={label}>
                    <header>
                      <strong>{label}</strong>
                      <b>{count}</b>
                    </header>
                    <div className="demo-funnel-drop" />
                    {[0, 1, 2].map((item) => (
                      <div className="demo-funnel-skeleton" key={item}>
                        <i />
                        <i />
                      </div>
                    ))}
                  </section>
                ))}
                <article className="demo-moving-lead">
                  <strong>Mariana Costa</strong>
                  <span>Pizzaria Toscana</span>
                  <b>Instagram</b>
                </article>
              </main>
              <footer>
                <i /> Lead avançando automaticamente no funil
              </footer>
            </div>
          )}
          {scene === 'report' && (
            <div className="demo-report">
              <header>
                <div>
                  <strong>Relatório do CRM</strong>
                  <span>Últimos 30 dias</span>
                </div>
                <small>
                  <i /> Dados atualizados
                </small>
              </header>
              <div className="demo-report-metrics">
                <article>
                  <span>Novos leads</span>
                  <strong>142</strong>
                  <small>+18% no período</small>
                </article>
                <article>
                  <span>Agendamentos</span>
                  <strong>51</strong>
                  <small>36% de conversão</small>
                </article>
                <article>
                  <span>Vendas atribuídas</span>
                  <strong>R$ 54.320</strong>
                  <small>31 pedidos</small>
                </article>
              </div>
              <section className="demo-report-chart">
                <header>
                  <strong>Evolução dos leads</strong>
                  <span>média de 4,7 por dia</span>
                </header>
                <svg
                  viewBox="0 0 600 100"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Crescimento de leads durante os últimos 30 dias"
                >
                  <path
                    className="report-area"
                    d="M0 88 L24 80 L48 62 L72 70 L96 49 L120 76 L144 84 L168 57 L192 40 L216 48 L240 30 L264 56 L288 65 L312 38 L336 22 L360 30 L384 12 L408 50 L432 58 L456 28 L480 44 L504 35 L528 60 L552 66 L576 31 L600 18 L600 100 L0 100 Z"
                  />
                  <path
                    className="report-line"
                    d="M0 88 L24 80 L48 62 L72 70 L96 49 L120 76 L144 84 L168 57 L192 40 L216 48 L240 30 L264 56 L288 65 L312 38 L336 22 L360 30 L384 12 L408 50 L432 58 L456 28 L480 44 L504 35 L528 60 L552 66 L576 31 L600 18"
                  />
                </svg>
              </section>
              <section className="demo-report-sources">
                <strong>Vendas por canal</strong>
                {[
                  ['WhatsApp', 'R$ 27.460', 82],
                  ['Instagram', 'R$ 18.230', 54],
                  ['Indicação', 'R$ 8.630', 26]
                ].map(([label, value, width]) => (
                  <div key={label}>
                    <span>
                      <b>{label}</b>
                      <strong>{value}</strong>
                    </span>
                    <i>
                      <b style={{ width: `${width}%` }} />
                    </i>
                  </div>
                ))}
              </section>
            </div>
          )}
          {scene === 'team' && (
            <div className="demo-ai-team">
              <header>
                <div>
                  <strong>Sua equipe de IA</strong>
                  <span>Especialistas para cada área do delivery</span>
                </div>
                <b>
                  <i /> 3 agentes prontos
                </b>
              </header>
              <main>
                {previewAgents.map((agent, index) => (
                  <article key={agent.id} style={{ '--agent-delay': `${index * 70}ms` } as React.CSSProperties}>
                    <span className={`agent-face agent-face-${agent.id}`} aria-hidden="true" />
                    <div>
                      <strong>{agent.name}</strong>
                      <span>{agent.role}</span>
                      {/* Abaixo do nome: ao lado, o selo tomava a largura e cortava o nome do agente. */}
                      {!agent.live && <em className="demo-agent-soon">Em desenvolvimento</em>}
                    </div>
                    {agent.live && <i aria-label="Disponível" />}
                  </article>
                ))}
              </main>
              <footer>
                <span className="agent-face agent-face-leo" aria-hidden="true" />
                <div>
                  <strong>Leo encontrou uma oportunidade</strong>
                  <span>126 clientes têm alta chance de recompra.</span>
                </div>
                <b>Ver sugestão</b>
              </footer>
            </div>
          )}
          {scene === 'assistant' && (
            <div className="demo-conversation">
              <header>
                <span className="agent-face agent-face-leo" aria-hidden="true" />
                <div>
                  <strong>Leo</strong>
                  <span>Fidelização · online</span>
                </div>
                <b>IA de recompra</b>
              </header>
              <main>
                <div className="demo-chat-track">
                  <div className="demo-chat-row customer">
                    <span className="demo-client-face" aria-hidden="true" />
                    <p className="message customer">
                      <b>Camila</b>Oi! Faz um tempo que não peço. Tem alguma oferta hoje?<small>14:02</small>
                    </p>
                  </div>
                  <div className="demo-chat-row ai">
                    <span className="agent-face agent-face-nina" aria-hidden="true" />
                    <p className="message ai">
                      <b>Leo · IA</b>Oi, Camila! Separei uma oferta de recompra: 15% de desconto no seu combo favorito.
                      <small>14:02</small>
                    </p>
                  </div>
                  <div className="demo-chat-row customer short">
                    <span className="demo-client-face" aria-hidden="true" />
                    <p className="message customer">
                      <b>Camila</b>Adorei! Pode me enviar o cupom?<small>14:03</small>
                    </p>
                  </div>
                  <div className="demo-chat-row ai final">
                    <span className="agent-face agent-face-nina" aria-hidden="true" />
                    <p className="message ai">
                      <b>Leo · IA</b>Claro! Use VOLTEI15 no próximo pedido. O cupom vale até domingo.
                      <small>14:03</small>
                    </p>
                  </div>
                </div>
              </main>
              <footer>✓ Cliente recuperada com oferta personalizada</footer>
            </div>
          )}
          {scene === 'diagnostic' && (
            <div className="demo-diagnostic">
              <header>
                <div>
                  <span>Diagnóstico do delivery</span>
                  <strong>Onde agir primeiro</strong>
                </div>
                <b>
                  78<small>/100</small>
                </b>
              </header>
              <main>
                {[
                  ['Vendas', 82],
                  ['Ticket médio', 68],
                  ['Fidelização', 46],
                  ['Oferta', 76]
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <i>
                      <b style={{ width: `${value}%` }} />
                    </i>
                    <strong>{value}</strong>
                  </div>
                ))}
              </main>
              <footer>
                <span>Principal oportunidade</span>
                <strong>Trazer clientes antigos de volta</strong>
              </footer>
            </div>
          )}
          {scene === 'orders' && (
            <div className="demo-orders">
              <header>
                <div>
                  <span>Pedidos de hoje</span>
                  <strong>24 pedidos</strong>
                </div>
                <b>R$ 1.842</b>
              </header>
              <main>
                <div>
                  <i className="ready" />
                  <span>
                    <b>#1842</b> 2 × Smash da casa
                  </span>
                  <strong>R$ 74</strong>
                  <small>Pronto</small>
                </div>
                <div>
                  <i />
                  <span>
                    <b>#1841</b> Combo família
                  </span>
                  <strong>R$ 112</strong>
                  <small>Preparando</small>
                </div>
                <div>
                  <i className="waiting" />
                  <span>
                    <b>#1840</b> Pizza grande
                  </span>
                  <strong>R$ 89</strong>
                  <small>Novo</small>
                </div>
              </main>
              <footer>
                <span>Horário mais forte</span>
                <strong>19h–21h</strong>
                <span>Ticket médio</span>
                <strong>R$ 76</strong>
              </footer>
            </div>
          )}
        </div>
        <div className="demo-timeline">
          <button
            type="button"
            className="demo-play"
            onClick={() => setPlaying((current) => !current)}
            aria-label={playing ? 'Pausar demonstração' : 'Reproduzir demonstração'}
          >
            {playing ? 'Ⅱ' : '▶'}
          </button>
          {demoScenes.map((item) => (
            <button
              type="button"
              key={item.id}
              className={scene === item.id ? 'active' : ''}
              onClick={() => selectScene(item.id)}
            >
              <i />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className={`demo-progress ${playing ? 'is-playing' : ''}`} key={`${scene}-${playing}`}>
          <i />
        </div>
      </div>
      <div className="demo-dots" aria-hidden="true">
        {[...Array(18)].map((_, index) => (
          <i key={index} />
        ))}
      </div>
    </section>
  );
}

export function Auth({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { signIn } = useAppSession();
  /** Depois de entrar: a tela que a pessoa tentou abrir (ex.: o link do lembrete do plano) ou o painel. */
  const [afterLogin] = useState(
    () => returnPath(location.state) ?? voltarParaOutroApp(location.search) ?? '/dashboard'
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
  const googleClientId = !register && !window.deliverydqDesktop ? opcoes?.googleClientId : null;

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
    <main className="auth auth-split">
      <section className="auth-side">
        <Link className="auth-home" to="/">
          <Logo />
        </Link>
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
            <p className="eyebrow">{register ? 'Comece sem custo' : 'Bem-vindo de volta'}</p>
            <h1>{register ? 'Seu diagnóstico começa aqui.' : 'Entre na sua conta.'}</h1>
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
              placeholder="voce@negocio.com"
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
              <Link className="auth-forgot" to="/esqueci-senha">
                Esqueci minha senha
              </Link>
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
              {loading ? 'Aguarde...' : register ? 'Continuar para diagnóstico' : 'Entrar'}
            </Button>
            {googleClientId && (
              <GoogleLoginButton clientId={googleClientId} onCredential={entrarComGoogle} disabled={loading} />
            )}
            {opcoes &&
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
          Ao continuar, você concorda com os <Link to="/termos">Termos de uso</Link> e a{' '}
          <Link to="/privacidade">Política de privacidade</Link>.
        </p>
      </section>
      <AuthProductPreview />
    </main>
  );
}
