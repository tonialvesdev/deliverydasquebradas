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
    id: '2026-12-04-1',
    date: '2026-12-04',
    title: 'Impressão mais estável e quadro de pedidos novo',
    items: [
      {
        title: 'Comanda sem letras estranhas',
        text: 'O programa envia a comanda para a impressora no ritmo do papel e limpa a impressora antes de começar. Isso resolve as folhas que saíam com letras estranhas quando vários pedidos chegavam juntos.'
      },
      {
        title: 'Teste com folhas seguidas',
        text: 'Em Configurações → Impressora, o teste agora imprime 3 folhas seguidas. Se alguma sair com letras estranhas, o sistema muda sozinho para o modo de compatibilidade e testa de novo.'
      },
      {
        title: 'Impressora instalada duas vezes',
        text: 'Quando a mesma impressora aparece instalada mais de uma vez no Windows, o sistema avisa na tela da impressora.'
      },
      {
        title: 'Quadro de pedidos de cara nova',
        text: 'No topo, o que pede atenção: atrasados, prontos sem entregador e cancelados. Cada pedido mostra o tempo, a barra do prazo e a situação; o botão da etapa aparece ao passar o mouse.'
      }
    ]
  },
  {
    id: '2026-12-03-7',
    date: '2026-12-03',
    title: 'Entregador da rede chamado sozinho',
    items: [
      {
        title: 'Chamada automática',
        text: 'O pedido de entrega chama um entregador da rede sozinho assim que entra em preparo. Para desligar, desmarque "Chamar sozinho" no pedido. O botão "Chamar entregador da rede" continua para chamar à mão.'
      }
    ]
  },
  {
    id: '2026-12-03-5',
    date: '2026-12-03',
    title: 'Conversa com o entregador da rede',
    items: [
      {
        title: 'Chat com o entregador',
        text: 'No pedido com entregador da rede, "Conversar com" abre a conversa com ele, para avisar que o pedido está pronto ou combinar a retirada.'
      },
      {
        title: 'Cliente ausente',
        text: 'Se o cliente não atender, o entregador espera 10 minutos no endereço e registra uma foto. O pedido volta para a loja como cancelado, com o motivo.'
      }
    ]
  },
  {
    id: '2026-12-03-6',
    date: '2026-12-03',
    title: 'App do entregador 1.4.0 e conversas na Central',
    audience: 'admin',
    items: [
      {
        title: 'Conversas da rede',
        text: 'Nova aba em Atendimento: entregadores pedindo ajuda e clientes contestando um "cliente ausente" (com a foto do local).'
      },
      {
        title: 'App 1.4.0',
        text: 'Voz ao ficar online e offline, som da oferta repetindo por 20 s (também com o app fechado), moedas ao concluir, chat, cliente ausente e modo noite com o tempo no mapa.'
      }
    ]
  },
  {
    id: '2026-12-03-4',
    date: '2026-12-03',
    title: 'App do entregador 1.3.0',
    audience: 'admin',
    items: [
      {
        title: 'Online com a tela bloqueada',
        text: 'No app Android, ficar online liga o aviso fixo "Você está online" e a localização continua sendo enviada com o app fechado. Ficar offline desliga.'
      },
      {
        title: 'Início com mapa',
        text: 'O Início do entregador mostra o mapa com a posição dele; na entrega, o mapa mostra a loja ou o cliente.'
      }
    ]
  },
  {
    id: '2026-12-03-3',
    date: '2026-12-03',
    title: 'Operação ao vivo na Central',
    audience: 'admin',
    items: [
      {
        title: 'Operação ao vivo',
        text: 'Mapa com os entregadores online (verde livre, amarelo em entrega), chamadas procurando, pedidos sem entregador e entregas paradas há mais de 20 minutos. Atualiza sozinha.'
      },
      {
        title: 'Ficha do entregador',
        text: 'Na verificação, o entregador aprovado mostra entregas e repasses dos últimos 30 dias, a taxa de aceite das ofertas e se está online.'
      }
    ]
  },
  {
    id: '2026-12-03-2',
    date: '2026-12-03',
    title: 'Entregador da rede',
    items: [
      {
        title: 'Chamar entregador da rede',
        text: 'No pedido de entrega, embaixo da escolha do entregador, o botão "Chamar entregador da rede" procura um entregador do Delivery das Quebradas perto da loja. Você vê quem aceitou e em que etapa ele está.'
      },
      {
        title: 'Sem entregador por perto',
        text: 'Se ninguém estiver disponível, o pedido mostra "Nenhum entregador disponível agora", com as opções de tentar de novo, aguardar ou mandar com o seu motoboy.'
      },
      {
        title: 'Código de entrega',
        text: 'Em pedido pago pelo app, o cliente vê um código de 4 números no acompanhamento e diz ao entregador na porta.'
      }
    ]
  },
  {
    id: '2026-12-03-1',
    date: '2026-12-03',
    title: 'Central DDQ e rede de entregadores',
    audience: 'admin',
    items: [
      {
        title: 'Central DDQ',
        text: 'A administração saiu do gestor e virou a Central DDQ, em /central e no launcher próprio. O botão "Central" fica no trilho do gestor.'
      },
      {
        title: 'Verificação de entregadores',
        text: 'Os entregadores se cadastram em /entregador. Na Central, a equipe confere cada documento e aprova, pede correção ou recusa.'
      }
    ]
  },
  {
    id: '2026-12-02-3',
    date: '2026-12-02',
    title: 'Entregas: raio da loja, prioridade das regiões e folga dos entregadores',
    items: [
      {
        title: 'Raio geral da loja',
        text: 'Em Ajustes → Áreas de entrega, defina até quantos km a loja entrega e a taxa para quem está nesse raio, fora das regiões desenhadas. O cliente fora do raio vê a distância e até onde a loja entrega.'
      },
      {
        title: 'Regiões com prioridade e edição',
        text: 'Quando uma região fica dentro de outra, vale a de prioridade maior (no empate, a menor). Agora dá para editar nome, taxa, pedido mínimo e prioridade de uma região já criada.'
      },
      {
        title: 'Pedido mínimo que diz quanto falta',
        text: 'Abaixo do mínimo do endereço, o cliente vê quanto falta para fechar o pedido.'
      },
      {
        title: 'Entregadores: folga do dia e desempenho',
        text: 'Marque quem está de folga hoje: ele some da escolha do entregador até amanhã. Em Desempenho, veja entregas, tempo médio na rua e quanto pagar a cada um, com o repasse gravado em cada pedido.'
      }
    ]
  },
  {
    id: '2026-12-02-2',
    date: '2026-12-02',
    title: 'Painel novo, histórico de pedidos e cardápio em tabela',
    items: [
      {
        title: 'Painel novo',
        text: 'Os módulos ficam na barra de ícones à esquerda. No topo: o status da loja, as conversas, o suporte e as notificações.'
      },
      {
        title: 'Histórico de pedidos',
        text: 'Os pedidos de qualquer período, com busca por número, cliente ou telefone, e o total vendido, os cancelados e o ticket médio.'
      },
      {
        title: 'Cardápio em tabela',
        text: 'Categorias ao lado e itens em lista. Marque vários para pôr à venda, esgotar ou pausar de uma vez; os complementos têm uma aba própria.'
      },
      {
        title: 'Horários e Ajustes',
        text: 'Os horários aparecem numa grade da semana. Aceite automático, tempo de preparo, impressora, áreas de entrega e iFood ficam juntos em Ajustes.'
      }
    ]
  },
  {
    id: '2026-12-02-1',
    date: '2026-12-02',
    title: 'Gestor de pedidos no lugar do PDV',
    items: [
      {
        title: 'Gestor de pedidos',
        text: 'Os pedidos que os clientes fazem pela vitrine do app passam por Novos, Em preparo, Prontos, Em rota e Finalizados. Toque no cartão para abrir o pedido ao lado; o botão amarelo leva à próxima etapa.'
      },
      {
        title: 'Em rota, Cardápio rápido e Conversas',
        text: 'No topo do gestor: as entregas no mapa por entregador, esgotar ou pausar um item com um toque, e as conversas com os clientes com respostas prontas.'
      },
      {
        title: 'Termômetro da operação',
        text: 'Atrasos e cancelamentos das últimas 2 horas, com a dica do que fazer (ligar o aceite automático, aumentar o tempo de preparo, pausar a loja).'
      },
      {
        title: 'Sistema mais simples',
        text: 'Saíram o WhatsApp, o CRM, cupons, caixa, estoque, nota fiscal e as ferramentas de IA. Ficam o gestor, o cardápio, a cozinha, os entregadores, as áreas de entrega, os horários e a impressão.'
      }
    ]
  },
  {
    id: '2026-12-01-3',
    date: '2026-12-01',
    title: 'Status da loja, painel operacional e Financeiro',
    items: [
      {
        title: 'Status da loja no menu',
        text: 'No topo do menu: loja aberta, pausada ou fechada. Toque para pausar por 15, 30, 60 ou 120 minutos (o cardápio e o app param de receber pedidos) e para voltar a receber.'
      },
      {
        title: 'Painel operacional no Início',
        text: 'Vendas, pedidos, ticket médio, cancelamentos, nota e pedidos pelo app, comparados com o período anterior.'
      },
      {
        title: 'Chat no cartão do pedido',
        text: 'No PDV, o pedido com mensagem nova do cliente mostra "Chat" em vermelho. Um toque abre a conversa.'
      },
      {
        title: 'Financeiro',
        text: 'Em Análises → Financeiro: o que você vendeu pelo app, a comissão de cada pedido e o que fica com a loja.'
      }
    ]
  },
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
