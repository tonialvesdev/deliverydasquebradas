import { useEffect, useState } from 'react';
import { api, type ContatoDoSite } from '../../services/api/client';
import './central-contatos.css';

/**
 * Central · Contatos do site: quem deixou o contato no "Fale com a gente" (vender no app, planos, baixar o sistema,
 * ajuda para entrar). Os novos ficam em cima; depois de responder pelo telefone, marque como respondido.
 */

const ORIGEM: Record<string, string> = {
  inicio: 'Quer vender no app',
  planos: 'Planos',
  baixar: 'Baixar o sistema',
  entrar: 'Ajuda para entrar',
  outro: 'Outro assunto'
};

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

export function ContatosDoSitePanel() {
  const [lista, setLista] = useState<ContatoDoSite[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .contatosDoSite()
        .then(({ contatos }) => ativo && setLista(contatos))
        .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.'));
    void carregar();
    const id = window.setInterval(carregar, 30_000);
    return () => {
      ativo = false;
      window.clearInterval(id);
    };
  }, []);

  const responder = async (id: string) => {
    try {
      await api.marcarContatoRespondido(id);
      setLista(
        (itens) =>
          itens?.map((item) =>
            item.id === id ? { ...item, situacao: 'respondido', respondidoEm: new Date().toISOString() } : item
          ) ?? null
      );
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível marcar.');
    }
  };

  if (erro && !lista) return <p className="mkt-erro">{erro}</p>;
  if (!lista) return <p className="mkt-vazio">Carregando…</p>;
  const novos = lista.filter((item) => item.situacao === 'novo').length;
  return (
    <section className="ctt" aria-label="Contatos do site">
      <p className="ctt-resumo">
        <span className={`ctt-selo ${novos ? 'is-novo' : 'is-ok'}`}>
          {novos === 0 ? 'Nenhum contato esperando' : novos === 1 ? '1 contato esperando' : `${novos} contatos esperando`}
        </span>
        Pedidos do "Fale com a gente" do site. Responda pelo telefone ou e-mail e marque como respondido.
      </p>
      {erro && <p className="mkt-erro">{erro}</p>}
      {lista.length === 0 && <p className="mkt-vazio">Ninguém deixou contato pelo site ainda.</p>}
      <ul className="ctt-lista">
        {lista.map((contato) => (
          <li key={contato.id} className={contato.situacao === 'novo' ? 'is-novo' : ''}>
            <header>
              <strong>{contato.nome}</strong>
              <em className="ctt-selo is-neutro">{ORIGEM[contato.origem] ?? ORIGEM.outro}</em>
              <time dateTime={contato.criadoEm}>{quando(contato.criadoEm)}</time>
            </header>
            <p className="ctt-mensagem">{contato.mensagem}</p>
            <p className="ctt-dados">
              <a href={`tel:${contato.telefone.replace(/[^\d+]/g, '')}`}>{contato.telefone}</a>
              {contato.email && <a href={`mailto:${contato.email}`}>{contato.email}</a>}
              {contato.loja && <span>Loja: {contato.loja}</span>}
            </p>
            <footer>
              {contato.situacao === 'novo' ? (
                <button type="button" onClick={() => void responder(contato.id)}>
                  Marcar como respondido
                </button>
              ) : (
                <span className="ctt-selo is-ok">
                  Respondido{contato.respondidoPor ? ` por ${contato.respondidoPor}` : ''}
                  {contato.respondidoEm ? ` · ${quando(contato.respondidoEm)}` : ''}
                </span>
              )}
            </footer>
          </li>
        ))}
      </ul>
    </section>
  );
}
