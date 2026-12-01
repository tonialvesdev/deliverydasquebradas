/**
 * Novidades: o que mudou para a loja em cada atualização. Aparece uma vez para quem já usava o sistema antes da
 * data da nota (conta nova não vê o histórico) e fica guardada em "Novidades", no Início.
 *
 * A cada atualização que muda algo para o cliente, acrescente uma nota NO TOPO, com id novo. Só o que o lojista
 * percebe. Mudança interna da empresa (painel de administração, equipe interna) vai com `audience: 'admin'`:
 * aparece só para os administradores, nunca para o lojista.
 */

export type Novidade = {
  /** Único e em ordem (data + sequência): é o que marca a nota como vista. */
  id: string;
  /** Dia da atualização (AAAA-MM-DD). */
  date: string;
  title: string;
  items: { title: string; text: string }[];
  /** 'admin': só os administradores do sistema veem (novidade do painel de administração). */
  audience?: 'admin';
};

/** Notas que esta pessoa vê: o lojista nunca vê as dos administradores. */
export const novidadesPara = (isAdmin: boolean, all = NOVIDADES) =>
  all.filter((note) => isAdmin || note.audience !== 'admin');

export const NOVIDADES: Novidade[] = [
  {
    id: '2026-12-01-2',
    date: '2026-12-01',
    title: 'Chat com o cliente e ícone novo',
    items: [
      {
        title: 'Chat do pedido',
        text: 'No menu, Chat: converse com quem está fazendo pedido. O cliente escreve pela tela de acompanhamento do pedido e vê a sua resposta na hora. Mensagens novas aparecem com um número vermelho na conversa.'
      },
      {
        title: 'App Delivery das Quebradas',
        text: 'Sua loja aparece na vitrine do app junto com as outras lojas da quebrada. Em Configurações → Seu cardápio digital, escolha se ela aparece e em qual categoria.'
      },
      {
        title: 'Ícone DDQ',
        text: 'O sistema, o app do computador e a aba do navegador ganharam o ícone DDQ.'
      }
    ]
  },
  {
    id: '2026-12-01-1',
    date: '2026-12-01',
    title: 'Bem-vindo ao Delivery das Quebradas',
    items: [
      {
        title: 'Primeira versão',
        text: 'Pedidos, cardápio digital, PDV, cozinha, entregas e WhatsApp num só lugar, com a cara do Delivery das Quebradas.'
      }
    ]
  }
];

/** Notas que a pessoa ainda não viu: mais novas que a última vista e de depois da criação da conta. */
export function novidadesPendentes(lastSeenId: string | null, accountCreatedAt: string, all: Novidade[] = NOVIDADES) {
  const createdDay = accountCreatedAt.slice(0, 10);
  return all.filter((note) => (!lastSeenId || note.id > lastSeenId) && note.date > createdDay);
}
