/**
 * Atendente automático do WhatsApp SEM IA (grátis): responde por palavras-chave com textos que a loja escreve.
 * Boas-vindas com o link do cardápio, horário, entrega, pagamento, endereço, "cadê meu pedido" e "falar com
 * atendente". O pedido em si é feito pelo cardápio digital. Com a IA ligada (chave no servidor), ela assume.
 */

export type AutoReplyIntent = 'handoff' | 'status' | 'hours' | 'delivery' | 'payment' | 'address' | 'menu' | 'greeting';

export interface AutoReplySettings {
  enabled: boolean;
  /** Primeira mensagem da conversa (ou depois de 12 horas sem conversa). */
  welcome: string;
  /** Acrescentado às boas-vindas quando a loja está fechada. */
  closed: string;
  hours: string;
  delivery: string;
  payment: string;
  address: string;
  status: string;
  handoff: string;
  /** Quando não entendeu: vai uma vez, depois fica quieto até a equipe responder. */
  fallback: string;
  /** Perguntas próprias da loja: palavras separadas por vírgula → resposta. */
  custom: { keywords: string; reply: string }[];
}

export const AUTO_REPLY_VARIABLES = [
  ['cliente', 'Nome do cliente'],
  ['loja', 'Nome da loja'],
  ['link', 'Link do cardápio'],
  ['horario', 'Horário de funcionamento'],
  ['situacao', 'Aberta ou fechada agora'],
  ['entrega', 'Taxa e tempo de entrega/retirada'],
  ['pagamentos', 'Formas de pagamento'],
  ['endereco', 'Endereço da loja'],
  ['pedido', 'Situação do último pedido do cliente']
] as const;

export const DEFAULT_AUTO_REPLIES: AutoReplySettings = {
  enabled: false,
  welcome: 'Olá, {cliente}! Bem-vindo(a) à {loja} 😊\nFaça seu pedido pelo nosso cardápio digital: {link}',
  closed: 'No momento estamos fechados. {horario}',
  hours: 'Nosso horário: {horario} {situacao}',
  delivery: '{entrega}\nO valor certo da entrega aparece no cardápio ao informar o endereço: {link}',
  payment: 'Aceitamos: {pagamentos}.',
  address: 'Estamos em: {endereco}',
  status: '{pedido}',
  handoff: 'Certo! Já chamei alguém da equipe para falar com você. É só aguardar um instante. 🙂',
  fallback: 'Para pedir, use o cardápio: {link}\nSe preferir falar com uma pessoa, responda *atendente*.',
  custom: []
};

const MAX_TEXT = 600;
const MAX_CUSTOM = 15;
const clip = (value: unknown, max: number, fallback: string) =>
  typeof value === 'string' ? value.trim().slice(0, max) : fallback;

export function sanitizeAutoReplies(
  value: unknown,
  previous: AutoReplySettings = DEFAULT_AUTO_REPLIES
): AutoReplySettings {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const text = (key: keyof AutoReplySettings) =>
    clip(input[key], MAX_TEXT, previous[key] as string) || (DEFAULT_AUTO_REPLIES[key] as string);
  const custom = Array.isArray(input.custom)
    ? input.custom
        .slice(0, MAX_CUSTOM)
        .map((item) => {
          const entry = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          return { keywords: clip(entry.keywords, 200, ''), reply: clip(entry.reply, MAX_TEXT, '') };
        })
        .filter((item) => item.keywords && item.reply)
    : previous.custom;
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : previous.enabled,
    welcome: text('welcome'),
    closed: text('closed'),
    hours: text('hours'),
    delivery: text('delivery'),
    payment: text('payment'),
    address: text('address'),
    status: text('status'),
    handoff: text('handoff'),
    fallback: text('fallback'),
    custom
  };
}

const normalize = (value: string) =>
  ` ${value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/** Palavras de cada pergunta (sem acento, minúsculas; " palavra " casa a palavra inteira). */
const INTENT_WORDS: [AutoReplyIntent, string[]][] = [
  ['handoff', [' atendente ', ' humano ', ' pessoa ', ' falar com ', ' alguem ', ' gerente ', ' reclamacao ']],
  [
    'status',
    [
      ' acompanhar ',
      ' cade ',
      ' meu pedido ',
      ' demora ',
      ' demorando ',
      ' ja saiu ',
      ' saiu ',
      ' status ',
      ' previsao ',
      ' chega ',
      ' chegando '
    ]
  ],
  [
    'hours',
    [
      ' horario ',
      ' que horas ',
      ' abre ',
      ' abrem ',
      ' fecha ',
      ' fecham ',
      ' aberto ',
      ' aberta ',
      ' funcionando ',
      ' funciona '
    ]
  ],
  ['delivery', [' entrega ', ' entregam ', ' taxa ', ' frete ', ' delivery ', ' retirada ', ' retirar ', ' buscar ']],
  [
    'payment',
    [
      ' pagamento ',
      ' pagar ',
      ' pix ',
      ' cartao ',
      ' dinheiro ',
      ' debito ',
      ' credito ',
      ' aceita ',
      ' aceitam ',
      ' troco '
    ]
  ],
  ['address', [' endereco ', ' onde fica ', ' onde voces ', ' localizacao ', ' local ']],
  [
    'menu',
    [
      ' cardapio ',
      ' menu ',
      ' preco ',
      ' precos ',
      ' valor ',
      ' quanto custa ',
      ' quero ',
      ' pedido ',
      ' pedir ',
      ' promocao '
    ]
  ],
  ['greeting', [' oi ', ' ola ', ' bom dia ', ' boa tarde ', ' boa noite ', ' eai ', ' opa ', ' hello ']]
];

/** O que o cliente perguntou (pode ser mais de uma coisa). "Atendente" vale sozinho. */
export function detectIntents(text: string): AutoReplyIntent[] {
  const value = normalize(text);
  const found = INTENT_WORDS.filter(([, words]) => words.some((word) => value.includes(word))).map(
    ([intent]) => intent
  );
  if (found.includes('handoff')) return ['handoff'];
  // "status" e "menu" compartilham "pedido": com pergunta de status, não manda o cardápio de novo.
  return found.includes('status') ? found.filter((intent) => intent !== 'menu') : found;
}

/** Resposta própria da loja cujas palavras aparecem na mensagem. */
export function customReply(text: string, custom: AutoReplySettings['custom']) {
  const value = normalize(text);
  return custom.find((item) =>
    item.keywords
      .split(',')
      .map((word) => normalize(word))
      .some((word) => word.trim() && value.includes(word))
  )?.reply;
}

export function fillTemplate(template: string, data: Record<string, string>) {
  return template
    .replace(/\{(\w+)\}/g, (whole, key: string) => (key in data ? data[key] : whole))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export type AutoReplyDecision = { text: string; handoff: boolean } | null;

/**
 * Monta a resposta: boas-vindas na primeira mensagem (com o aviso de loja fechada), as respostas das perguntas
 * reconhecidas e, se nada foi reconhecido depois das boas-vindas, o "não entendi" uma vez.
 */
export function composeAutoReply(input: {
  settings: AutoReplySettings;
  text: string;
  firstContact: boolean;
  fallbackSent: boolean;
  open: boolean;
  data: Record<string, string>;
}): AutoReplyDecision {
  const { settings, data } = input;
  const intents = detectIntents(input.text);
  if (intents.includes('handoff')) return { text: fillTemplate(settings.handoff, data), handoff: true };
  const parts: string[] = [];
  // Quem veio acompanhar o pedido (botão do cardápio) recebe só a situação, sem as boas-vindas e o link de novo.
  if (input.firstContact && !intents.includes('status')) {
    parts.push(settings.welcome);
    if (!input.open) parts.push(settings.closed);
  }
  const own = customReply(input.text, settings.custom);
  if (own) parts.push(own);
  const answers: Partial<Record<AutoReplyIntent, string>> = {
    status: settings.status,
    hours: input.firstContact && !input.open ? undefined : settings.hours,
    delivery: settings.delivery,
    payment: settings.payment,
    address: settings.address,
    // Boas-vindas já levam o link; depois, "cardápio"/"quero pedir" recebe o link de novo.
    menu: input.firstContact ? undefined : 'Nosso cardápio: {link}'
  };
  for (const intent of intents) {
    const answer = answers[intent];
    if (answer && !parts.includes(answer)) parts.push(answer);
  }
  if (!parts.length) {
    if (input.fallbackSent) return null;
    parts.push(settings.fallback);
  }
  return { text: fillTemplate(parts.join('\n\n'), data), handoff: false };
}
