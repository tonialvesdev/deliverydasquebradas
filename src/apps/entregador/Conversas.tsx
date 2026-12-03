import { useState } from 'react';
import { ConversaRede, useConversa, type ConversaCarregada } from '../../components/chat/ConversaRede';
import { api } from './api';

/**
 * Conversas da entrega no app do entregador: com o cliente, com a loja e com o suporte da Central. Tela cheia por
 * cima da entrega; atualiza a cada 4 segundos enquanto aberta.
 */

type Canal = 'cliente' | 'loja' | 'suporte';
const ABAS: { canal: Canal; nome: string }[] = [
  { canal: 'cliente', nome: 'Cliente' },
  { canal: 'loja', nome: 'Loja' },
  { canal: 'suporte', nome: 'Suporte' }
];
const RAPIDAS: Record<Canal, string[]> = {
  cliente: ['Saí com o seu pedido', 'Cheguei', 'Estou no portão', 'Chego em 5 min', 'Não acho o número'],
  loja: ['Estou chegando na loja', 'Cheguei na loja', 'O pedido está pronto?', 'Peguei o pedido'],
  suporte: ['O cliente não atende', 'Endereço errado', 'Problema com o pedido', 'Tive um problema no caminho']
};

export function ConversasDaEntrega({
  pedido,
  nomeDoCliente,
  nomeDaLoja,
  aoFechar
}: {
  pedido: string;
  nomeDoCliente?: string;
  nomeDaLoja: string;
  aoFechar: () => void;
}) {
  const [canal, setCanal] = useState<Canal>('cliente');
  const { dados, erro, recarregar } = useConversa(() => api.conversas(pedido, canal));
  const porCanal = new Map((dados?.conversas ?? []).map((item) => [item.canal, item]));
  const atual = (porCanal.get(canal) as ConversaCarregada | undefined) ?? null;
  return (
    <div className="trb-conversas" role="dialog" aria-label="Conversas da entrega">
      <header className="trb-conversas-topo">
        <button type="button" onClick={aoFechar} aria-label="Voltar para a entrega">
          ←
        </button>
        <strong>Conversas</strong>
      </header>
      <div className="trb-conversas-abas" role="tablist">
        {ABAS.map((aba) => {
          const naoLidas = aba.canal === canal ? 0 : (porCanal.get(aba.canal)?.naoLidas ?? 0);
          return (
            <button
              key={aba.canal}
              type="button"
              role="tab"
              aria-selected={aba.canal === canal}
              className={aba.canal === canal ? 'is-ativa' : ''}
              onClick={() => setCanal(aba.canal)}
            >
              {aba.nome}
              {naoLidas > 0 && <em>{naoLidas}</em>}
            </button>
          );
        })}
      </div>
      <p className="trb-conversas-com">
        {canal === 'cliente'
          ? `Com ${nomeDoCliente ?? 'o cliente'}. O seu número não aparece para ele.`
          : canal === 'loja'
            ? `Com ${nomeDaLoja}.`
            : 'Com o atendimento do Delivery das Quebradas.'}
      </p>
      <ConversaRede
        key={canal}
        conversa={atual}
        meuPapel="entregador"
        rapidas={RAPIDAS[canal]}
        vazio={
          canal === 'suporte' ? 'Conte o que aconteceu. Um atendente responde por aqui.' : 'Nenhuma mensagem ainda.'
        }
        fechada="A conversa fecha 1 hora depois da entrega."
        aoEnviar={async (texto) => {
          await api.enviarMensagem(pedido, canal, texto);
          await recarregar();
        }}
      />
      {erro && <p className="ent-erro">{erro}</p>}
    </div>
  );
}
