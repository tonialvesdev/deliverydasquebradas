import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { LandingHeader } from '../components/landing/LandingHeader';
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

export function Download() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });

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

  return (
    <>
      <LandingHeader />
      <main className="download-page">
        <section className="section download-hero">
          <div className="download-copy">
            <p className="eyebrow">Download</p>
            <h1>Instale o Delivery das Quebradas no computador da loja.</h1>
            <p>
              O app abre o sistema numa janela própria, avisa de pedido novo com som e imprime direto na impressora da
              cozinha. As atualizações chegam sozinhas.
            </p>
          </div>

          <div className="download-card">
            <span className="download-card-icon">
              <Icon name="download" />
            </span>
            <h2>Delivery das Quebradas para Windows</h2>
            <p className="download-requisitos">Windows 10 ou 11, 64 bits</p>

            {estado.tipo === 'carregando' && <p className="download-status">Procurando a versão mais nova…</p>}

            {estado.tipo === 'pronto' && (
              <>
                <a
                  className="button download-botao"
                  href={`${PASTA}/${encodeURIComponent(estado.instalador.arquivo)}`}
                  download
                >
                  <Icon name="download" />
                  Baixar para Windows
                </a>
                <p className="download-status">
                  Versão {estado.instalador.versao}
                  {estado.instalador.tamanhoMb ? ` · ${estado.instalador.tamanhoMb} MB` : ''}
                </p>
              </>
            )}

            {estado.tipo === 'indisponivel' && (
              <>
                <p className="download-status">O instalador está sendo atualizado. Peça o link ao consultor.</p>
                <a
                  className="button download-botao"
                  href={linkConsultor('Olá! Quero o link para baixar o Delivery das Quebradas.')}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Falar com um consultor
                </a>
              </>
            )}
          </div>
        </section>

        <section className="section download-passos">
          <h2>Como instalar</h2>
          <div className="three">
            <article>
              <i>01</i>
              <h3>Baixe e abra o arquivo</h3>
              <p>Ele fica na pasta Downloads. Dê dois cliques para instalar.</p>
            </article>
            <article>
              <i>02</i>
              <h3>Se o Windows avisar</h3>
              <p>
                Na tela azul &quot;O Windows protegeu o computador&quot;, clique em <b>Mais informações</b> e depois em{' '}
                <b>Executar assim mesmo</b>.
              </p>
            </article>
            <article>
              <i>03</i>
              <h3>Entre com seu acesso</h3>
              <p>Use o e-mail e a senha combinados com o seu consultor.</p>
            </article>
          </div>
          <p className="download-ajuda">
            Ainda não é cliente ou precisa de ajuda?{' '}
            <a href={linkConsultor()} target="_blank" rel="noopener noreferrer">
              Fale com um consultor no WhatsApp
            </a>
            .
          </p>
        </section>
      </main>
    </>
  );
}
