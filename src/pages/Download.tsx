import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconeLd, RodapeLanding, TopoLanding, type NomeIconeLd } from '../components/landing/PartesLanding';
import { linkConsultor } from '../config/empresa';

/** Pasta que o servidor publica em /downloads/desktop (a mesma de onde o app instalado busca as atualizações). */
const PASTA = '/downloads/desktop';

interface Instalador {
  versao: string;
  arquivo: string;
  tamanhoMb: number | null;
}

/**
 * Lê o latest.yml que o electron-builder gera junto do instalador. Ele diz qual é o arquivo da versão
 * mais nova, então o botão acompanha cada instalador novo enviado ao servidor sem mexer nesta página.
 */
export function lerLatestYml(texto: string): Instalador | null {
  const campo = (nome: string) =>
    texto
      .match(new RegExp(`^${nome}:\\s*(.+)$`, 'm'))?.[1]
      ?.trim()
      .replace(/^['"]|['"]$/g, '');
  const versao = campo('version');
  const arquivo = campo('path');
  // O nome vira parte do endereço: só aceita um nome de arquivo .exe simples, sem pastas.
  if (!versao || !arquivo || !/^[\w.() -]+\.exe$/i.test(arquivo)) return null;
  const tamanho = Number(texto.match(/^\s+size:\s*(\d+)\s*$/m)?.[1]);
  return { versao, arquivo, tamanhoMb: tamanho > 0 ? Math.round(tamanho / 1_000_000) : null };
}

type Estado = { tipo: 'carregando' } | { tipo: 'pronto'; instalador: Instalador } | { tipo: 'indisponivel' };

type App = 'loja' | 'cliente' | 'entregador';

interface InfoApp {
  aba: string;
  nome: string;
  icone?: string;
  iconeLd?: NomeIconeLd;
  eyebrow: string;
  titulo: string;
  texto: string;
  requisitos: string;
  passos: { titulo: string; texto: string }[];
}

const LIBERAR = {
  titulo: 'Libere a instalação',
  texto:
    'Se o Android pedir, toque em Configurações e ative "Permitir desta fonte" para o navegador. Depois volte e instale.'
};

const APPS: Record<App, InfoApp> = {
  loja: {
    aba: 'Sistema da loja',
    nome: 'Delivery das Quebradas para Windows',
    iconeLd: 'computador',
    eyebrow: 'Para lojas',
    titulo: 'O sistema da loja no seu computador.',
    texto:
      'Abre o gestor de pedidos numa janela própria, avisa de pedido novo com som e imprime direto na impressora da cozinha. As atualizações chegam sozinhas.',
    requisitos: 'Windows 10 ou 11, 64 bits',
    passos: [
      { titulo: 'Baixe e abra o arquivo', texto: 'Ele fica na pasta Downloads. Dê dois cliques para instalar.' },
      {
        titulo: 'Se o Windows avisar',
        texto:
          'Na tela azul "O Windows protegeu o computador", clique em Mais informações e depois em Executar assim mesmo.'
      },
      { titulo: 'Entre com seu acesso', texto: 'Use o e-mail e a senha combinados com o seu consultor.' }
    ]
  },
  cliente: {
    aba: 'App do cliente',
    nome: 'App do cliente',
    icone: '/cliente-192.png?v=2',
    eyebrow: 'Para quem pede',
    titulo: 'Peça das lojas da sua quebrada pelo celular.',
    texto:
      'Veja quem entrega no seu endereço, monte o pedido, pague do seu jeito e acompanhe até chegar, com o entregador no mapa.',
    requisitos: 'Android 7 ou mais novo · no iPhone e no computador, peça pelo site',
    passos: [
      { titulo: 'Baixe o app', texto: 'Toque em Baixar no celular. O arquivo vai para a pasta Downloads.' },
      LIBERAR,
      { titulo: 'Crie sua conta', texto: 'Abra o app, crie a conta com e-mail e celular e escolha a loja.' }
    ]
  },
  entregador: {
    aba: 'Quer ser entregador?',
    nome: 'App do entregador',
    icone: '/entregador-192.png',
    eyebrow: 'Para entregadores',
    titulo: 'Quer ser entregador da rede DDQ?',
    texto:
      'As corridas da sua região chegam no celular, com o endereço, a rota no mapa e o valor a receber. Você escolhe quando trabalhar e o repasse sai toda semana, no Pix.',
    requisitos: 'Android 7 ou mais novo · moto, CNH e documentos para o cadastro',
    passos: [
      { titulo: 'Baixe o app do entregador', texto: 'Toque em Baixar no celular e abra o arquivo da pasta Downloads.' },
      LIBERAR,
      {
        titulo: 'Faça o cadastro',
        texto:
          'Mande as fotos dos documentos pelo app e aguarde a aprovação. Aprovado, é só ficar online para receber corridas.'
      }
    ]
  }
};
const ORDEM: App[] = ['loja', 'cliente', 'entregador'];
const eApp = (valor: string | null): valor is App => valor === 'loja' || valor === 'cliente' || valor === 'entregador';

/** Página dos aplicativos: sistema da loja (Windows), app do cliente e app do entregador (Android), em abas. */
export function Download() {
  const [params, setParams] = useSearchParams();
  const pedido = params.get('app');
  const app: App = eApp(pedido) ? pedido : 'loja';
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });

  useEffect(() => {
    document.title = 'Aplicativos · Delivery das Quebradas';
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    fetch(`${PASTA}/latest.yml`, { cache: 'no-store', signal: controle.signal })
      .then((resposta) => (resposta.ok ? resposta.text() : ''))
      .then((texto) => {
        const instalador = lerLatestYml(texto);
        setEstado(instalador ? { tipo: 'pronto', instalador } : { tipo: 'indisponivel' });
      })
      .catch(() => {
        if (!controle.signal.aborted) setEstado({ tipo: 'indisponivel' });
      });
    return () => controle.abort();
  }, []);

  const info = APPS[app];
  const escolher = (proximo: App) => setParams(proximo === 'loja' ? {} : { app: proximo }, { replace: true });

  return (
    <div className="ld">
      <TopoLanding />
      <main className="ld-wrap ld-dl">
        <p className="ld-eyebrow">Aplicativos</p>
        <h1 className="ld-dl-titulo">Baixe o app certo para você.</h1>
        <div className="ld-dl-abas" role="tablist" aria-label="Aplicativos">
          {ORDEM.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`aba-${id}`}
              aria-selected={app === id}
              aria-controls="painel-app"
              className={app === id ? 'on' : ''}
              onClick={() => escolher(id)}
            >
              {APPS[id].aba}
            </button>
          ))}
        </div>

        <section className="ld-dl-painel" id="painel-app" role="tabpanel" aria-labelledby={`aba-${app}`}>
          <div className="ld-dl-copy">
            <p className="ld-eyebrow">{info.eyebrow}</p>
            <h2>{info.titulo}</h2>
            <p>{info.texto}</p>
          </div>
          <div className="ld-dl-card">
            {info.icone ? (
              <img src={info.icone} alt="" width={64} height={64} />
            ) : (
              <span className="ld-dl-cardicon">
                <IconeLd nome={info.iconeLd ?? 'baixar'} tamanho={30} />
              </span>
            )}
            <h3>{info.nome}</h3>
            <p className="ld-dl-req">{info.requisitos}</p>
            {app === 'loja' ? (
              <BotaoWindows estado={estado} />
            ) : (
              <>
                <a
                  className="ld-btn primary ld-dl-botao"
                  href={
                    app === 'cliente'
                      ? '/downloads/cliente/cliente-ddq.apk'
                      : '/downloads/entregador/entregador-ddq.apk'
                  }
                  download
                >
                  <IconeLd nome="baixar" tamanho={18} />
                  {app === 'cliente' ? 'Baixar o app (Android)' : 'Baixar o app do entregador'}
                </a>
                {app === 'cliente' ? (
                  <Link className="ld-dl-alt" to="/pedir">
                    iPhone ou computador: pedir pelo site
                  </Link>
                ) : (
                  <a className="ld-dl-alt" href="/entregador">
                    iPhone: abrir o app pelo navegador
                  </a>
                )}
              </>
            )}
          </div>
        </section>

        <section className="ld-dl-passos" aria-labelledby="ld-passos-titulo">
          <h2 id="ld-passos-titulo">Como instalar</h2>
          <ol className="ld-steps">
            {info.passos.map((passo, indice) => (
              <li key={passo.titulo} className="ld-step">
                <div className="ld-stepnum">{String(indice + 1).padStart(2, '0')}</div>
                <h3>{passo.titulo}</h3>
                <p>{passo.texto}</p>
              </li>
            ))}
          </ol>
          <p className="ld-dl-ajuda">
            Precisa de ajuda? <a href={linkConsultor('baixar')}>Fale com a gente</a>.
          </p>
        </section>
      </main>
      <RodapeLanding />
    </div>
  );
}

function BotaoWindows({ estado }: { estado: Estado }) {
  if (estado.tipo === 'carregando') return <p className="ld-dl-status">Procurando a versão mais nova…</p>;
  if (estado.tipo === 'indisponivel')
    return (
      <>
        <p className="ld-dl-status">O instalador está sendo atualizado. Peça o link ao consultor.</p>
        <a className="ld-btn primary ld-dl-botao" href={linkConsultor('baixar')}>
          Falar com um consultor
        </a>
      </>
    );
  return (
    <>
      <a
        className="ld-btn primary ld-dl-botao"
        href={`${PASTA}/${encodeURIComponent(estado.instalador.arquivo)}`}
        download
      >
        <IconeLd nome="baixar" tamanho={18} />
        Baixar para Windows
      </a>
      <p className="ld-dl-status">
        Versão {estado.instalador.versao}
        {estado.instalador.tamanhoMb ? ` · ${estado.instalador.tamanhoMb} MB` : ''}
      </p>
    </>
  );
}
