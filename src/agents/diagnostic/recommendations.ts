import type {
  Business,
  CoherenceIssue,
  OrdersInsights,
  Recommendation,
  ScoreCategories,
  ScoreCategory
} from '../../types';

const library: Record<ScoreCategory, Omit<Recommendation, 'category'>[]> = {
  ticket: [
    {
      title: 'Monte combos com margem',
      description: 'Agrupe o item principal, acompanhamento e bebida para elevar o valor por pedido.'
    },
    {
      title: 'Ative adicionais relevantes',
      description: 'Destaque extras simples no checkout, como molhos, sobremesas e bebidas.'
    }
  ],
  loyalty: [
    {
      title: 'Crie uma campanha de recompra',
      description: 'Convide clientes que já compraram para voltar com uma oferta de segunda compra.'
    },
    {
      title: 'Reative clientes inativos',
      description: 'Segmente quem não pede há 30 dias e envie uma mensagem com benefício objetivo.'
    }
  ],
  traffic: [
    {
      title: 'Revise o investimento em aquisição',
      description: 'Teste uma campanha por objetivo e acompanhe o retorno antes de aumentar o orçamento.'
    },
    {
      title: 'Diversifique a entrada de pedidos',
      description: 'Fortaleça um canal direto para reduzir a dependência de um único marketplace.'
    }
  ],
  offer: [
    {
      title: 'Destaque produtos de maior margem',
      description: 'Organize o cardápio para tornar os itens mais rentáveis fáceis de escolher.'
    },
    {
      title: 'Planeje ofertas para dias fracos',
      description: 'Use uma promoção específica em horários de menor demanda em vez de descontos gerais.'
    }
  ],
  marketing: [
    {
      title: 'Deixe sua presença digital consistente',
      description: 'Mantenha Instagram e canais de pedido atualizados com cardápio e chamadas claras.'
    },
    {
      title: 'Meça a origem dos pedidos',
      description: 'Registre o canal de cada venda para saber qual ação realmente traz resultado.'
    }
  ],
  sales: [
    {
      title: 'Crie uma meta semanal de pedidos',
      description: 'Divida a meta mensal em blocos menores para acompanhar a evolução com antecedência.'
    },
    {
      title: 'Aproveite horários de menor movimento',
      description: 'Faça uma oferta pontual para transformar períodos ociosos em novos pedidos.'
    }
  ]
};

const moeda = (valor: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(valor);

interface Contexto {
  orders?: OrdersInsights | null;
  issues?: CoherenceIssue[];
}

/**
 * Recomendações guiadas pelos pedidos reais.
 * A leitura de dia fraco, concentração de canal e horário de pico vale mais que
 * qualquer conselho genérico — é o que o dono não enxerga sozinho.
 */
function porDados(contexto: Contexto): Partial<Record<ScoreCategory, Recommendation>> {
  const { orders } = contexto;
  if (!orders) return {};

  const dados: Partial<Record<ScoreCategory, Recommendation>> = {};

  // Dia fraco: vale ação específica em vez de "planeje ofertas".
  const concentracao = orders.busiest && orders.busiest.share >= 22;
  if (orders.quietest && orders.quietest.share <= 9 && orders.weekdays.length >= 5) {
    dados.sales = {
      category: 'sales',
      title: `Recupere ${orders.quietest.label}`,
      description: `${orders.quietest.label} responde por apenas ${orders.quietest.share}% dos seus pedidos, contra ${orders.busiest.share}% de ${orders.busiest.label}. Uma oferta exclusiva nesse dia tende a render mais que um desconto geral.`
    };
  } else if (concentracao) {
    dados.sales = {
      category: 'sales',
      title: `Reduza a dependência de ${orders.busiest.label}`,
      description: `${orders.busiest.share}% dos pedidos se concentram em ${orders.busiest.label}. Distribuir demanda ao longo da semana melhora a operação e evita pico de cozinha.`
    };
  }

  // Horário de pico: orienta oferta fora do pico.
  if (orders.peakHourShare >= 20) {
    dados.offer = {
      category: 'offer',
      title: `Oferta fora do pico das ${orders.peakHour}`,
      description: `As ${orders.peakHour} concentram ${orders.peakHourShare}% dos pedidos. Promover os horários vizinhos aumenta o volume sem sobrecarregar a cozinha no pico.`
    };
  }

  // Dependência de canal medida em pedidos, não em intenção declarada.
  if (orders.channels.length > 1 && orders.mainChannelShare >= 60) {
    dados.traffic = {
      category: 'traffic',
      title: `Menos dependência de ${orders.channels[0].channel}`,
      description: `${orders.mainChannelShare}% dos pedidos chegam por ${orders.channels[0].channel}. Cada ponto de participação que migra para um canal direto reduz taxa e aumenta a margem.`
    };
  }

  // Recompra lida dos próprios pedidos.
  if (orders.totalCustomers >= 20 && orders.returningRate < 40) {
    dados.loyalty = {
      category: 'loyalty',
      title: 'Aumente a recompra de quem já pediu',
      description: `Só ${orders.returningRate}% dos seus ${orders.totalCustomers} clientes pediram mais de uma vez em ${orders.days} dias. Trabalhar a segunda compra custa menos que conquistar cliente novo.`
    };
  } else if (orders.returningRate >= 45 && orders.totalCustomers >= 20) {
    dados.loyalty = {
      category: 'loyalty',
      title: 'Aproveite a base fiel que você já tem',
      description: `${orders.returningRate}% dos clientes voltaram a pedir no período. Essa base responde bem a programa de pontos e a lançamentos de cardápio.`
    };
  }

  // Ticket real medido nos pedidos.
  if (Number.isFinite(orders.averageTicket) && orders.averageTicket > 0) {
    const ganho = orders.averageTicket * 0.1 * orders.totalOrders;
    dados.ticket = {
      category: 'ticket',
      title: 'Suba o ticket com combo do item campeão',
      description: `Seu ticket real nos pedidos é ${moeda(orders.averageTicket)}. Apenas 10% de aumento nesse valor representaria cerca de ${moeda(ganho)} a mais nos ${orders.totalOrders} pedidos analisados.`
    };
  }

  return dados;
}

export function getRecommendations(
  business: Business,
  categories: ScoreCategories,
  contexto: Contexto = {}
): Recommendation[] {
  void business;
  const guiadas = porDados(contexto);
  const issues = contexto.issues ?? [];

  const maisFracas = (Object.entries(categories) as [ScoreCategory, number][])
    .sort((a, b) => a[1] - b[1])
    .map(([categoria]) => categoria);

  const escolhidas: Recommendation[] = [];
  for (const categoria of maisFracas) {
    if (escolhidas.length >= 3) break;
    const guiada = guiadas[categoria];
    if (guiada) escolhidas.push(guiada);
    else escolhidas.push({ ...library[categoria][0], category: categoria });
  }

  // Um problema de coerência é mais urgente que qualquer recomendação: sem dado
  // confiável, a ação sugerida pode estar mirando o alvo errado.
  const critico = issues.find((problema) => problema.severity === 'erro');
  if (critico) {
    const area = maisFracas[0];
    escolhidas[escolhidas.length - 1] = {
      category: area,
      title: 'Confirme seus números antes de agir',
      description: `${critico.message} Enquanto essa diferença existir, o diagnóstico e as recomendações podem estar apontando para o gargalo errado.`
    };
  }

  return escolhidas.slice(0, 3);
}
