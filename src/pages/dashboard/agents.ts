import type { AgentId } from '../../types';

export const AGENT_CHAT_PROFILES: Partial<
  Record<AgentId, { welcome: string; suggestions: string[]; pending: string }>
> = {
  bia: {
    welcome: 'Posso transformar suas ofertas em campanhas, legendas e chamadas mais claras.',
    suggestions: [
      'Crie uma campanha para o fim de semana',
      'Melhore a legenda desta oferta',
      'Monte um calendário de conteúdo'
    ],
    pending: 'A Bia está pronta para trabalhar com marketing, mas ainda precisa de uma API de IA para criar a campanha.'
  },
  leo: {
    welcome: 'Posso ajudar a converter conversas em vendas e organizar seus follow-ups.',
    suggestions: ['Crie uma mensagem de venda', 'Monte um follow-up para orçamento', 'Como responder uma objeção?'],
    pending:
      'O Leo está pronto para atuar em vendas, mas ainda precisa de uma API de IA para elaborar a resposta comercial.'
  },
  nina: {
    welcome: 'Posso criar ações de recompra e recuperar clientes que deixaram de pedir.',
    suggestions: ['Crie uma campanha de recompra', 'Recupere clientes inativos', 'Monte uma régua de fidelização'],
    pending:
      'A Nina está pronta para trabalhar a fidelização, mas ainda precisa de uma API de IA para analisar e responder.'
  },
  max: {
    welcome: 'Posso interpretar campanhas, custos e resultados para indicar onde otimizar.',
    suggestions: ['Analise meu custo por pedido', 'Onde devo reduzir investimento?', 'Compare minhas campanhas'],
    pending:
      'O Max está pronto para analisar o tráfego, mas ainda precisa de uma API de IA conectada aos dados das campanhas.'
  },
  lia: {
    welcome: 'Posso desenvolver conceitos de anúncios, roteiros e direções visuais.',
    suggestions: [
      'Crie um conceito para anúncio',
      'Escreva um roteiro de vídeo curto',
      'Sugira três ideias de criativo'
    ],
    pending: 'A Lia está pronta para desenvolver criativos, mas ainda precisa de uma API de IA para gerar as propostas.'
  },
  dante: {
    welcome: 'Posso reunir os resultados da operação e transformar números em prioridades.',
    suggestions: ['Resuma meus resultados', 'Defina as prioridades da semana', 'Crie um plano de ação'],
    pending:
      'O Dante está pronto para consolidar a estratégia, mas ainda precisa de uma API de IA para produzir a análise.'
  },
  bruno: {
    welcome: 'Posso organizar receitas, despesas, margem e rentabilidade do delivery.',
    suggestions: ['Calcule minha margem', 'Analise minhas despesas', 'Onde estou perdendo dinheiro?'],
    pending: 'O Bruno está pronto para apoiar o financeiro, mas ainda precisa de uma API de IA conectada aos dados.'
  }
};
export const AGENT_WORKSPACES: Partial<
  Record<AgentId, { title: string; metrics: { label: string; value: string }[]; panelTitle: string }>
> = {
  bia: {
    title: 'Marketing em foco',
    metrics: [
      { label: 'Campanhas', value: '0' },
      { label: 'Alcance', value: '0' },
      { label: 'Conversões', value: '0' }
    ],
    panelTitle: 'Desempenho das campanhas'
  },
  leo: {
    title: 'Funil de vendas',
    metrics: [
      { label: 'Leads', value: '0' },
      { label: 'Follow-ups', value: '0' },
      { label: 'Vendas', value: 'R$ 0' }
    ],
    panelTitle: 'Conversões por etapa'
  },
  nina: {
    title: 'Fidelização',
    metrics: [
      { label: 'Clientes ativos', value: '0' },
      { label: 'Recompras', value: '0' },
      { label: 'Recuperados', value: '0' }
    ],
    panelTitle: 'Retenção de clientes'
  },
  max: {
    title: 'Tráfego pago',
    metrics: [
      { label: 'Investimento', value: 'R$ 0' },
      { label: 'Cliques', value: '0' },
      { label: 'CPA', value: 'R$ 0' }
    ],
    panelTitle: 'Resultados por campanha'
  },
  lia: {
    title: 'Produção criativa',
    metrics: [
      { label: 'Conceitos', value: '0' },
      { label: 'Roteiros', value: '0' },
      { label: 'Anúncios', value: '0' }
    ],
    panelTitle: 'Produção do período'
  },
  dante: {
    title: 'Visão da gestão',
    metrics: [
      { label: 'Receita', value: 'R$ 0' },
      { label: 'Pedidos', value: '0' },
      { label: 'Prioridades', value: '0' }
    ],
    panelTitle: 'Resumo da operação'
  },
  bruno: {
    title: 'Financeiro',
    metrics: [
      { label: 'Receita', value: 'R$ 0' },
      { label: 'Custos', value: 'R$ 0' },
      { label: 'Lucro', value: 'R$ 0' }
    ],
    panelTitle: 'Fluxo financeiro'
  }
};
export const SECTIONS = [
  { id: 'visao-geral', label: 'Visão geral' },
  { id: 'diagnostico', label: 'Diagnóstico' },
  { id: 'pedidos', label: 'Seus pedidos' },
  { id: 'equipe', label: 'Equipe de IA' }
];
