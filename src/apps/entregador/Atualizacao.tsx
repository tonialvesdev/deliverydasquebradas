import { useEffect, useState } from 'react';

/**
 * Aviso de versão nova do app do entregador, no mesmo jeito do app da loja: "Atualizar agora" ou "Depois".
 *
 * O app é web: a versão nova já está no servidor, e atualizar é recarregar. Quem deixa o app aberto o dia todo
 * (ou instalado na tela inicial) continuaria na versão antiga; por isso ele confere de tempos em tempos e sempre que
 * volta para a tela, comparando o arquivo do app que o servidor entrega com o que está rodando.
 */
const INTERVALO = 10 * 60_000;
const ARQUIVO_DO_APP = /\/assets\/entregador-[A-Za-z0-9_-]+\.js/;

const arquivoEmUso = () =>
  document
    .querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/entregador-"]')
    ?.src.match(ARQUIVO_DO_APP)?.[0] ?? '';

async function arquivoNoServidor() {
  try {
    const resposta = await fetch('/entregador', { cache: 'no-store' });
    if (!resposta.ok) return '';
    return (await resposta.text()).match(ARQUIVO_DO_APP)?.[0] ?? '';
  } catch {
    return '';
  }
}

export function AvisoDeAtualizacao({ podeInterromper = true }: { podeInterromper?: boolean }) {
  const [nova, setNova] = useState('');
  const [adiada, setAdiada] = useState('');
  useEffect(() => {
    const atual = arquivoEmUso();
    // No `npm run dev` não há arquivo com nome de versão: nada a comparar.
    if (!atual) return;
    const conferir = async () => {
      const servidor = await arquivoNoServidor();
      if (servidor && servidor !== atual) setNova(servidor);
    };
    void conferir();
    const timer = window.setInterval(() => void conferir(), INTERVALO);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void conferir();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);
  // "Depois" vale para esta versão; se sair outra, pergunta de novo.
  if (!nova || adiada === nova || !podeInterromper) return null;
  return (
    <div className="ent-atualizacao-fundo">
      <section
        className="ent-atualizacao"
        role="alertdialog"
        aria-labelledby="ent-atualizacao-titulo"
        aria-describedby="ent-atualizacao-texto"
      >
        <h2 id="ent-atualizacao-titulo">Nova versão do app do entregador</h2>
        <p id="ent-atualizacao-texto">
          Ao atualizar, o app recarrega em poucos segundos já na versão nova. Seu cadastro e suas entregas continuam
          como estão.
        </p>
        <div>
          <button type="button" className="ent-botao is-secundario" onClick={() => setAdiada(nova)}>
            Depois
          </button>
          <button type="button" className="ent-botao" onClick={() => window.location.reload()}>
            Atualizar agora
          </button>
        </div>
      </section>
    </div>
  );
}
