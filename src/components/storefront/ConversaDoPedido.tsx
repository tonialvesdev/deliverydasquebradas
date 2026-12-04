import { useState } from 'react';
import { ConversaRede, useConversa, type ConversaCarregada } from '../chat/ConversaRede';

/**
 * Acompanhamento do pedido (entrega pela rede): conversa com o entregador e, se ele registrou o cliente ausente, a
 * foto do local com o botão para contestar com um atendente.
 */

type Resposta = {
  disponivel: boolean;
  entregadorNome?: string;
  entregador?: ConversaCarregada;
  contestacao?: ConversaCarregada;
};
type Ausencia = { chegouEm?: string; esperouDesde: string; fotoEm: string; tipo?: 'recusou' };

const hora = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    : '';

async function pedir<T>(caminho: string, corpo?: unknown): Promise<T> {
  const resposta = await fetch(`/api/rede-chat/cliente/${caminho}`, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo)
  });
  const dados = (await resposta.json().catch(() => ({}))) as T & { message?: string };
  if (!resposta.ok) throw new Error(dados.message ?? 'Não foi possível enviar.');
  return dados;
}

export function ConversaDoPedido({ token, ausencia }: { token: string; ausencia?: Ausencia }) {
  const [aberta, setAberta] = useState<'entregador' | 'contestacao' | null>(null);
  const canal = aberta === 'contestacao' ? 'contestacao' : 'cliente';
  // Fechado: confere de 15 em 15 s se chegou mensagem; aberto: de 4 em 4 s.
  const { dados, recarregar } = useConversa(
    () => pedir<Resposta>(`${encodeURIComponent(token)}?canal=${aberta ? canal : 'nenhum'}`),
    true,
    aberta ? 4000 : 15_000
  );
  if (!dados?.disponivel && !ausencia) return null;
  const naoLidas = dados?.entregador?.naoLidas ?? 0;
  const enviar = async (texto: string) => {
    await pedir(`${encodeURIComponent(token)}/${canal}`, { texto });
    await recarregar();
  };

  return (
    <section className="sf-rede" aria-label="Entregador">
      {ausencia && (
        <div className="sf-rede-ausente">
          <strong>O entregador esteve no seu endereço</strong>
          <p>
            {ausencia.tipo === 'recusou'
              ? 'O pedido foi recusado na entrega e voltou para a loja.'
              : 'Ele esperou 10 minutos e não conseguiu falar com você. O pedido voltou para a loja.'}
          </p>
          <img
            src={`/api/rede/ausencia/${encodeURIComponent(token)}/foto`}
            alt="Foto do local tirada pelo entregador"
          />
          <ul>
            {ausencia.chegouEm && <li>Chegou às {hora(ausencia.chegouEm)}</li>}
            {ausencia.tipo !== 'recusou' && <li>Esperou a partir das {hora(ausencia.esperouDesde)}</li>}
            <li>Foto às {hora(ausencia.fotoEm)}</li>
          </ul>
          <small>
            Pela política de reembolso, pedidos não recebidos por ausência não são reembolsados automaticamente.
          </small>
          {aberta !== 'contestacao' && (
            <button type="button" className="sf-rede-contestar" onClick={() => setAberta('contestacao')}>
              Contestar com um atendente
            </button>
          )}
        </div>
      )}
      {!ausencia && dados?.disponivel && aberta !== 'entregador' && (
        <button type="button" className="sf-rede-falar" onClick={() => setAberta('entregador')}>
          Falar com {dados.entregadorNome ?? 'o entregador'}
          {naoLidas > 0 && <em>{naoLidas}</em>}
        </button>
      )}
      {aberta && (
        <div className="sf-rede-conversa">
          <div className="sf-rede-conversa-topo">
            <strong>
              {aberta === 'contestacao'
                ? 'Atendimento Delivery das Quebradas'
                : `Conversa com ${dados?.entregadorNome ?? 'o entregador'}`}
            </strong>
            <button type="button" onClick={() => setAberta(null)}>
              Fechar
            </button>
          </div>
          <ConversaRede
            conversa={(aberta === 'contestacao' ? dados?.contestacao : dados?.entregador) ?? null}
            meuPapel="cliente"
            rapidas={aberta === 'entregador' ? ['Já estou descendo', 'Pode deixar na portaria', 'Estou chegando'] : []}
            vazio={
              aberta === 'contestacao'
                ? 'Conte o que aconteceu. Um atendente analisa a foto e responde por aqui.'
                : 'Mande uma mensagem para o entregador.'
            }
            fechada="A conversa com o entregador fecha 1 hora depois da entrega."
            aoEnviar={enviar}
          />
        </div>
      )}
    </section>
  );
}
