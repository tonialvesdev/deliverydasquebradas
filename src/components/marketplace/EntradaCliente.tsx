import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { GoogleLoginButton } from '../auth/GoogleLoginButton';
import { celularValido, contaCliente, mascaraCelular } from '../../services/contaCliente';
import './entrada-cliente.css';

type Modo = 'entrar' | 'criar';

/**
 * Entrada do app do cliente: para pedir é preciso ter conta. Cria por e-mail (nome, e-mail, celular e senha) ou
 * pelo Google (aí só falta o celular). No celular ocupa a tela; no PC, a marca à esquerda e o formulário à direita.
 * `emJanela` mostra a mesma coisa por cima da loja (ao continuar o pedido).
 */
export function EntradaCliente({ emJanela = false, onFechar }: { emJanela?: boolean; onFechar?: () => void }) {
  const [modo, setModo] = useState<Modo>('entrar');
  const [googleId, setGoogleId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [celular, setCelular] = useState('');
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /** Conta nova pelo Google: guarda o token e pede só o celular. */
  const [peloGoogle, setPeloGoogle] = useState<{ credential: string; nome: string; email: string } | null>(null);

  useEffect(() => {
    contaCliente
      .opcoes()
      .then((opcoes) => setGoogleId(opcoes.googleClientId))
      .catch(() => setGoogleId(null));
  }, []);

  const executar = async (acao: () => Promise<unknown>) => {
    setErro('');
    setOcupado(true);
    try {
      await acao();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível concluir.');
    } finally {
      setOcupado(false);
    }
  };

  const enviar = (event: FormEvent) => {
    event.preventDefault();
    if (peloGoogle) {
      if (!celularValido(celular)) return setErro('Informe o celular com DDD, como (11) 91234-5678.');
      return void executar(() => contaCliente.google(peloGoogle.credential, { celular, nome: peloGoogle.nome }));
    }
    if (modo === 'entrar') return void executar(() => contaCliente.entrar(email, senha));
    if (nome.trim().length < 2) return setErro('Informe seu nome.');
    if (!celularValido(celular)) return setErro('Informe o celular com DDD, como (11) 91234-5678.');
    if (senha.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.');
    void executar(() => contaCliente.cadastrar({ nome, email, celular, senha }));
  };

  const comGoogle = (credential: string) =>
    void executar(async () => {
      const resposta = await contaCliente.google(credential);
      if ('precisaCelular' in resposta) setPeloGoogle({ credential, nome: resposta.nome, email: resposta.email });
    });

  const trocarModo = (proximo: Modo) => {
    setModo(proximo);
    setErro('');
  };

  const conteudo = (
    <div className="ec-painel">
      {emJanela && onFechar && (
        <button type="button" className="ec-fechar" onClick={onFechar} aria-label="Voltar para a loja">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
      {peloGoogle ? (
        <>
          <h1 id="ec-titulo">Falta só o seu celular</h1>
          <p className="ec-lead">
            Conta do Google <b>{peloGoogle.email}</b>. A loja e o entregador usam o celular para falar com você sobre o
            pedido.
          </p>
        </>
      ) : (
        <>
          <h1 id="ec-titulo">{modo === 'entrar' ? 'Entre para pedir' : 'Crie sua conta'}</h1>
          <p className="ec-lead">
            {modo === 'entrar'
              ? 'Com a conta, seus endereços, favoritos e pedidos ficam guardados.'
              : 'Leva um minuto. O celular é para a loja e o entregador falarem com você.'}
          </p>
          <div className="ec-abas" role="tablist" aria-label="Entrar ou criar conta">
            <button
              type="button"
              role="tab"
              aria-selected={modo === 'entrar'}
              className={modo === 'entrar' ? 'on' : ''}
              onClick={() => trocarModo('entrar')}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modo === 'criar'}
              className={modo === 'criar' ? 'on' : ''}
              onClick={() => trocarModo('criar')}
            >
              Criar conta
            </button>
          </div>
          {googleId && (
            <div className="ec-google">
              <GoogleLoginButton clientId={googleId} onCredential={comGoogle} disabled={ocupado} />
            </div>
          )}
          {googleId && <p className="ec-ou">ou com e-mail</p>}
        </>
      )}

      <form className="ec-form" onSubmit={enviar} noValidate>
        {!peloGoogle && modo === 'criar' && (
          <label>
            <span>Nome</span>
            <input
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              autoComplete="name"
              placeholder="Como a loja vai te chamar"
              maxLength={80}
              required
            />
          </label>
        )}
        {!peloGoogle && (
          <label>
            <span>E-mail</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              inputMode="email"
              placeholder="voce@exemplo.com"
              required
            />
          </label>
        )}
        {(peloGoogle || modo === 'criar') && (
          <label>
            <span>Celular com DDD</span>
            <input
              value={celular}
              onChange={(event) => setCelular(mascaraCelular(event.target.value))}
              autoComplete="tel-national"
              inputMode="tel"
              placeholder="(11) 91234-5678"
              required
            />
          </label>
        )}
        {!peloGoogle && (
          <label>
            <span>Senha</span>
            <div className="ec-senha">
              <input
                type={verSenha ? 'text' : 'password'}
                value={senha}
                onChange={(event) => setSenha(event.target.value)}
                autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
                placeholder={modo === 'criar' ? 'Pelo menos 8 caracteres' : ''}
                required
              />
              <button type="button" onClick={() => setVerSenha((atual) => !atual)}>
                {verSenha ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
          </label>
        )}
        {erro && (
          <p className="ec-erro" role="alert">
            {erro}
          </p>
        )}
        <button className="ec-principal" type="submit" disabled={ocupado}>
          {ocupado ? 'Aguarde…' : peloGoogle ? 'Criar minha conta' : modo === 'entrar' ? 'Entrar' : 'Criar conta'}
        </button>
        {peloGoogle && (
          <button type="button" className="ec-texto" onClick={() => setPeloGoogle(null)}>
            Usar outro jeito de entrar
          </button>
        )}
      </form>
      {(modo === 'criar' || peloGoogle) && (
        <p className="ec-legal">
          Ao criar a conta, você concorda com os <Link to="/termos">Termos de uso</Link> e a{' '}
          <Link to="/privacidade">Política de privacidade</Link>.
        </p>
      )}
    </div>
  );

  if (emJanela)
    return (
      <div className="ec ec-janela" role="dialog" aria-modal="true" aria-labelledby="ec-titulo">
        {conteudo}
      </div>
    );

  return (
    <main className="ec ec-pagina" aria-labelledby="ec-titulo">
      <aside className="ec-marca">
        <Link to="/" className="ec-logo" aria-label="Delivery das Quebradas, página inicial">
          <img src="/cliente-192.png" alt="" width={44} height={44} />
          <span>
            Delivery <b>das Quebradas</b>
          </span>
        </Link>
        <div className="ec-marca-texto">
          <p className="ec-marca-titulo">As lojas do seu bairro, na sua porta.</p>
          <ul>
            <li>Lanche, pizza, açaí e marmita de quem é da quebrada</li>
            <li>Acompanhe o pedido até chegar, com o entregador no mapa</li>
            <li>Pague no Pix, no cartão ou na entrega</li>
          </ul>
        </div>
      </aside>
      {conteudo}
    </main>
  );
}
