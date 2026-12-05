import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import '@fontsource-variable/dm-sans';
import { linkConsultor } from '../../config/empresa';
import { GoogleLoginButton } from '../auth/GoogleLoginButton';
import { celularValido, contaCliente, mascaraCelular } from '../../services/contaCliente';
import { Icone, type IconeNav } from './IconesMk';
import './entrada-cliente.css';

type Modo = 'entrar' | 'criar' | 'esqueci' | 'nova';

/** Campo em pílula com ícone à esquerda (e, na senha, o "Mostrar" à direita). */
function Campo({
  rotulo,
  icone,
  children,
  fim
}: {
  rotulo: string;
  icone: IconeNav;
  children: ReactNode;
  fim?: ReactNode;
}) {
  return (
    <label className="ec-campo">
      <span>{rotulo}</span>
      <span className="ec-campo-caixa">
        <Icone nome={icone} tamanho={18} />
        {children}
        {fim}
      </span>
    </label>
  );
}

/**
 * Entrada do app do cliente (esboço 5): para pedir é preciso ter conta. Cria por e-mail (nome, e-mail, celular e
 * senha) ou pelo Google (aí só falta o celular); "Esqueci a senha" manda um link por e-mail e o link (?senha=…)
 * abre a tela de senha nova. No celular, o hambúrguer fica no topo; no PC, na coluna da esquerda.
 * `emJanela` mostra a mesma coisa por cima da loja (ao continuar o pedido).
 */
export function EntradaCliente({ emJanela = false, onFechar }: { emJanela?: boolean; onFechar?: () => void }) {
  const [params, setParams] = useSearchParams();
  const codigoDoLink = params.get('senha');
  const [modo, setModo] = useState<Modo>(codigoDoLink ? 'nova' : 'entrar');
  const [googleId, setGoogleId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [celular, setCelular] = useState('');
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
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
    setAviso('');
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
    if (modo === 'esqueci') return void executar(async () => setAviso(await contaCliente.esqueciSenha(email)));
    if (modo === 'nova') {
      if (senha.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.');
      return void executar(async () => {
        await contaCliente.novaSenha(codigoDoLink ?? '', senha);
        // Entrou: tira o código do endereço.
        const next = new URLSearchParams(params);
        next.delete('senha');
        setParams(next, { replace: true });
      });
    }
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
    setAviso('');
  };

  const campoSenha = (
    <Campo
      rotulo={modo === 'nova' ? 'Senha nova' : 'Senha'}
      icone="cadeado"
      fim={
        <button type="button" className="ec-mostrar" onClick={() => setVerSenha((atual) => !atual)}>
          {verSenha ? 'Ocultar' : 'Mostrar'}
        </button>
      }
    >
      <input
        type={verSenha ? 'text' : 'password'}
        value={senha}
        onChange={(event) => setSenha(event.target.value)}
        autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
        placeholder={modo === 'entrar' ? '' : 'Pelo menos 8 caracteres'}
        required
      />
    </Campo>
  );
  const campoEmail = (
    <Campo rotulo="E-mail" icone="email">
      <input
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        autoComplete="email"
        inputMode="email"
        placeholder="voce@exemplo.com"
        required
      />
    </Campo>
  );
  const campoCelular = (
    <Campo rotulo="Celular com DDD" icone="celular">
      <input
        value={celular}
        onChange={(event) => setCelular(mascaraCelular(event.target.value))}
        autoComplete="tel-national"
        inputMode="tel"
        placeholder="(11) 91234-5678"
        required
      />
    </Campo>
  );

  const titulo = peloGoogle
    ? 'Falta só o seu celular'
    : modo === 'esqueci'
      ? 'Esqueceu a senha?'
      : modo === 'nova'
        ? 'Crie uma senha nova'
        : 'Olá!';
  const sub = peloGoogle ? (
    <>
      Conta do Google <b>{peloGoogle.email}</b>. A loja e o entregador usam o celular para falar com você sobre o
      pedido.
    </>
  ) : modo === 'esqueci' ? (
    'Mandamos um link para o seu e-mail para criar uma senha nova.'
  ) : modo === 'nova' ? (
    'Escolha a senha que vai usar para entrar no app.'
  ) : (
    'Entre para pedir das lojas da sua quebrada.'
  );

  const conteudo = (
    <div className="ec-painel">
      {emJanela && onFechar && (
        <button type="button" className="ec-fechar" onClick={onFechar} aria-label="Voltar para a loja">
          <Icone nome="fechar" tamanho={20} />
        </button>
      )}
      <h1 id="ec-titulo">{titulo}</h1>
      <p className="ec-lead">{sub}</p>

      <div className="ec-caixa">
        {!peloGoogle && (modo === 'entrar' || modo === 'criar') && (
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
        )}

        <form className="ec-form" onSubmit={enviar} noValidate>
          {!peloGoogle && modo === 'criar' && (
            <Campo rotulo="Nome" icone="usuario">
              <input
                value={nome}
                onChange={(event) => setNome(event.target.value)}
                autoComplete="name"
                placeholder="Como a loja vai te chamar"
                maxLength={80}
                required
              />
            </Campo>
          )}
          {!peloGoogle && modo !== 'nova' && campoEmail}
          {(peloGoogle || modo === 'criar') && campoCelular}
          {!peloGoogle && modo !== 'esqueci' && campoSenha}
          {!peloGoogle && modo === 'entrar' && (
            <button type="button" className="ec-esqueci" onClick={() => trocarModo('esqueci')}>
              Esqueci a senha
            </button>
          )}
          {erro && (
            <p className="ec-erro" role="alert">
              {erro}
              {/Fale com o atendimento/.test(erro) && (
                <>
                  {' '}
                  <a href={linkConsultor('outro')}>Falar agora</a>
                </>
              )}
            </p>
          )}
          {aviso && (
            <p className="ec-ok" role="status">
              {aviso}
            </p>
          )}
          <button className="ec-principal" type="submit" disabled={ocupado}>
            {ocupado
              ? 'Aguarde…'
              : peloGoogle
                ? 'Criar minha conta'
                : modo === 'entrar'
                  ? 'Entrar'
                  : modo === 'criar'
                    ? 'Criar conta'
                    : modo === 'esqueci'
                      ? 'Mandar o link'
                      : 'Salvar e entrar'}
          </button>
          {(peloGoogle || modo === 'esqueci' || modo === 'nova') && (
            <button
              type="button"
              className="ec-texto"
              onClick={() => {
                setPeloGoogle(null);
                trocarModo('entrar');
              }}
            >
              Voltar para entrar
            </button>
          )}
        </form>

        {!peloGoogle && googleId && (modo === 'entrar' || modo === 'criar') && (
          <>
            <p className="ec-ou">ou continue com</p>
            <div className="ec-google">
              <GoogleLoginButton clientId={googleId} onCredential={comGoogle} disabled={ocupado} />
            </div>
          </>
        )}

        {!peloGoogle && modo === 'entrar' && (
          <p className="ec-rodape">
            Não tem conta?{' '}
            <button type="button" onClick={() => trocarModo('criar')}>
              Criar conta
            </button>
          </p>
        )}
      </div>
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
          <img src="/cliente-192.png?v=2" alt="" width={48} height={48} />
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
        <small className="ec-credito">Foto: Eiliv Aceron / Unsplash</small>
      </aside>
      {conteudo}
    </main>
  );
}
