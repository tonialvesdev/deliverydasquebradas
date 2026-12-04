import { useEffect, useState } from 'react';
import { api, type ConversaDoSuporte } from '../../services/api/client';
import { ConversaRede, useConversa } from '../chat/ConversaRede';
import { ProvasDaContestacao } from './ProvasDaContestacao';
import './central-conversas.css';
import './central-contatos.css';

/**
 * Central · Conversas da rede: entregadores pedindo ajuda durante a entrega e clientes contestando um "cliente
 * ausente". As que esperam resposta vêm primeiro; resolver encerra (uma mensagem nova reabre).
 */

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

export function ConversasDaRedePanel({ aoContar }: { aoContar?: (aguardando: number) => void }) {
  const [lista, setLista] = useState<ConversaDoSuporte[] | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .conversasDoSuporte()
        .then(({ conversas }) => {
          if (!ativo) return;
          setLista(conversas);
          aoContar?.(conversas.filter((item) => item.aguardando).length);
        })
        .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.'));
    void carregar();
    const id = window.setInterval(carregar, 8000);
    return () => {
      ativo = false;
      window.clearInterval(id);
    };
  }, [aoContar]);
  const atual = lista?.find((item) => item.id === aberta);
  const { dados, recarregar } = useConversa(() => api.conversaDoSuporte(aberta ?? ''), Boolean(aberta));
  const resolver = async () => {
    if (!aberta) return;
    await api.resolverConversa(aberta);
    setLista(
      (itens) =>
        itens?.map((item) => (item.id === aberta ? { ...item, resolvida: true, aguardando: false } : item)) ?? null
    );
    await recarregar();
  };

  if (erro && !lista) return <p className="mkt-erro">{erro}</p>;
  if (!lista) return <p className="mkt-vazio">Carregando…</p>;
  return (
    <div className="cnv">
      <section className="cnv-lista" aria-label="Conversas">
        {lista.length === 0 && (
          <p className="cnv-vazio">
            Nenhuma conversa ainda. Elas aparecem quando um entregador pede ajuda ou um cliente contesta.
          </p>
        )}
        <ul>
          {lista.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`${item.id === aberta ? 'is-ativa' : ''} ${item.aguardando ? 'is-aguardando' : ''}`}
                onClick={() => setAberta(item.id)}
              >
                <span className={`cnv-tipo is-${item.canal}`}>
                  {item.canal === 'contestacao' ? 'Contestação' : 'Entregador'}
                </span>
                <strong>{item.quem || 'Sem nome'}</strong>
                <small>
                  Pedido #{item.numero ?? '—'} · {quando(item.ultimaEm)}
                </small>
                <span className="cnv-ultima">{item.ultimaMensagem}</span>
                {item.aguardando && <em>Aguardando resposta</em>}
                {item.resolvida && <em className="is-ok">Resolvida</em>}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="cnv-detalhe" aria-label="Conversa">
        {!atual ? (
          <p className="cnv-vazio">Escolha uma conversa à esquerda.</p>
        ) : (
          <>
            <header className="cnv-topo">
              <div>
                <strong>{atual.quem}</strong>
                <small>
                  {atual.canal === 'contestacao' ? 'Cliente contestando o "cliente ausente"' : 'Entregador da rede'} ·
                  pedido #{atual.numero ?? '—'}
                </small>
              </div>
              <div className="cnv-acoes">
                {atual.canal === 'contestacao' && atual.publicToken && (
                  <a
                    href={`/api/rede/ausencia/${encodeURIComponent(atual.publicToken)}/foto`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ver a foto do local
                  </a>
                )}
                {!atual.resolvida && (
                  <button type="button" onClick={() => void resolver()}>
                    Marcar como resolvida
                  </button>
                )}
              </div>
            </header>
            {atual.canal === 'contestacao' && <ProvasDaContestacao conversaId={atual.id} />}
            <ConversaRede
              key={atual.id}
              conversa={dados}
              meuPapel="suporte"
              rapidas={
                atual.canal === 'contestacao'
                  ? [
                      'Vamos analisar a foto e já respondemos',
                      'Conferimos e o reembolso foi aprovado',
                      'Conferimos: o entregador esteve no local'
                    ]
                  : ['Aguarde 10 minutos no endereço', 'Já vamos falar com a loja', 'Pode voltar à loja com o pedido']
              }
              vazio="Sem mensagens."
              aoEnviar={async (texto) => {
                await api.responderConversa(atual.id, texto);
                await recarregar();
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}
