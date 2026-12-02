/**
 * Primeiros passos: o guia que aparece no Início para quem acabou de criar a conta. Cada passo diz o que fazer,
 * por que vale a pena e abre a tela certa. O servidor marca sozinho o que já está feito.
 */

import { WHATSAPP } from '../config/recursos';

export type FirstStepId =
  | 'store-data'
  | 'look'
  | 'menu'
  | 'hours'
  | 'delivery'
  | 'payment'
  | 'whatsapp'
  | 'auto-replies'
  | 'notices'
  | 'printer'
  | 'test-order'
  | 'share';

export type FirstStep = {
  id: FirstStepId;
  title: string;
  /** Por que fazer, numa frase. */
  why: string;
  /** Como fazer, em passos curtos. */
  how: string[];
  /** Tela do sistema que o botão abre (/dashboard?tela=<slug>); sem ela, o passo tem ação própria. */
  slug?: string;
  action: string;
  /** Pode pular (não é obrigatório para vender). */
  optional?: boolean;
};

const TODOS_OS_PASSOS: FirstStep[] = [
  {
    id: 'store-data',
    title: 'Confira os dados da loja',
    why: 'O nome, a cidade e o WhatsApp da loja aparecem no cardápio e nas mensagens para o cliente.',
    how: [
      'Abra Conta e, em Dados da loja, clique em Atualizar para acertar o nome, a cidade e o estado.',
      'Em Endereço da loja, cadastre ou troque o endereço (é dele que sai a taxa de entrega).',
      'Coloque o WhatsApp da loja e confirme com o código que chega nele.'
    ],
    slug: 'conta',
    action: 'Abrir Conta'
  },
  {
    id: 'look',
    title: 'Coloque a logo e a capa do cardápio',
    why: 'A logo aparece no cardápio, na comanda impressa e na prévia do link enviado pelo WhatsApp.',
    how: [
      'Em Seu cardápio digital, envie a logo (quadrada) e uma foto de capa (horizontal).',
      'Ajuste o recorte na tela que abre e clique em Salvar.'
    ],
    slug: 'seu-cardapio-digital',
    action: 'Abrir Seu cardápio digital'
  },
  {
    id: 'menu',
    title: 'Cadastre o cardápio',
    why: 'Sem produtos o cliente não tem o que pedir.',
    how: [
      'Em Cardápio, crie as categorias (Lanches, Bebidas…) e os produtos com foto e preço.',
      'Use os complementos para tamanhos, sabores e adicionais.',
      'Tem o cardápio em foto ou PDF? Use Importar cardápio para cadastrar tudo de uma vez.'
    ],
    slug: 'cardapio',
    action: 'Abrir Cardápio'
  },
  {
    id: 'hours',
    title: 'Defina os horários de funcionamento',
    why: 'Fora do horário o cardápio fecha sozinho e avisa o cliente quando a loja abre.',
    how: ['Em Horários, ligue o horário automático e marque os turnos de cada dia.'],
    slug: 'horarios',
    action: 'Abrir Horários'
  },
  {
    id: 'delivery',
    title: 'Configure a entrega',
    why: 'O cardápio calcula a taxa pelo endereço do cliente e não aceita fora da sua área.',
    how: [
      'Em Áreas de entrega, coloque o endereço da loja.',
      'Desenhe as áreas no mapa com a taxa e o pedido mínimo de cada uma.',
      'Só trabalha com retirada? Desligue a entrega e este passo fica pronto.'
    ],
    slug: 'areas-de-entrega',
    action: 'Abrir Áreas de entrega'
  },
  {
    id: 'payment',
    title: 'Cadastre a chave Pix',
    why: 'Com a chave cadastrada, a loja fica pronta para o Pix online assim que ele for liberado no sistema.',
    how: ['Em Pagamentos, informe a chave Pix, o nome de quem recebe e a cidade, e salve.'],
    slug: 'pagamentos',
    action: 'Abrir Pagamentos'
  },
  {
    id: 'whatsapp',
    title: 'Conecte o WhatsApp da loja',
    why: 'Com o WhatsApp conectado, o sistema responde clientes e avisa sobre os pedidos.',
    how: [
      'Abra WhatsApp e escolha QR Code.',
      'No celular, abra o WhatsApp → Aparelhos conectados → Conectar um aparelho e leia o QR Code.'
    ],
    slug: 'whatsapp',
    action: 'Abrir WhatsApp'
  },
  {
    id: 'auto-replies',
    title: 'Ligue as respostas automáticas',
    why: 'O robô responde sozinho (e de graça) horário, entrega, pagamentos, link do cardápio e "cadê meu pedido".',
    how: [
      'Em Robô do WhatsApp, na aba Respostas automáticas, ligue o robô e revise os textos de cada resposta.',
      'Quando você digita numa conversa, o robô pausa nela; o painel ao lado do WhatsApp retoma.'
    ],
    slug: 'respostas-automaticas',
    action: 'Abrir o Robô do WhatsApp'
  },
  {
    id: 'notices',
    title: 'Ligue os avisos de pedido',
    why: 'O cliente recebe no WhatsApp: pedido recebido, em produção, saiu para entrega, entregue ou retirada feita.',
    how: [
      'Em Robô do WhatsApp, na aba Avisos do pedido, ligue as etapas que quer avisar e ajuste os textos se quiser.'
    ],
    slug: 'avisos',
    action: 'Abrir os avisos do pedido'
  },
  {
    id: 'printer',
    title: 'Configure a impressora',
    why: 'A comanda sai sozinha a cada pedido, com a logo da loja e o que cobrar na entrega.',
    how: [
      'Use o aplicativo do Delivery das Quebradas no computador da loja (baixe em deliverydasquebradas.maispedidoai.tech/download).',
      'Ligue a impressora no USB, abra Impressora e clique em Verificar impressora.',
      'Faça a impressão de teste e deixe ligada a impressão automática.'
    ],
    slug: 'impressora',
    action: 'Abrir Impressora',
    optional: true
  },
  {
    id: 'test-order',
    title: 'Faça um pedido de teste',
    why: 'Você vê o caminho do cliente: cardápio, pedido, aviso no WhatsApp, comanda e PDV.',
    how: [
      'Abra o seu cardápio, faça um pedido com o seu número e acompanhe no PDV.',
      'Mude as etapas (aceitar, saiu, entregue) e veja as mensagens chegando.',
      'Depois, cancele o pedido de teste no PDV.'
    ],
    action: 'Abrir meu cardápio'
  },
  {
    id: 'share',
    title: 'Divulgue o link do cardápio',
    why: 'Com o link na bio e no status, o cliente pede direto, sem taxa de aplicativo.',
    how: [
      'Copie o link e coloque na bio do Instagram e no status do WhatsApp.',
      'Mande para os seus clientes: a prévia mostra a logo e o nome da loja.'
    ],
    action: 'Copiar o link'
  }
];

/** Sem o WhatsApp no sistema (WHATSAPP em src/config/recursos.ts), os passos dele saem do guia. */
const PASSOS_DO_WHATSAPP: FirstStepId[] = ['whatsapp', 'auto-replies', 'notices'];
export const FIRST_STEPS: FirstStep[] = TODOS_OS_PASSOS.filter(
  (step) => WHATSAPP || !PASSOS_DO_WHATSAPP.includes(step.id)
);

export type FirstStepsStatus = {
  done: Partial<Record<FirstStepId, boolean>>;
  storefrontUrl: string;
};

/** Quantos passos estão feitos (o que é marcado no navegador entra junto). */
export function progressOf(done: Partial<Record<FirstStepId, boolean>>) {
  const total = FIRST_STEPS.length;
  const count = FIRST_STEPS.filter((step) => done[step.id]).length;
  return { count, total, complete: count === total };
}
