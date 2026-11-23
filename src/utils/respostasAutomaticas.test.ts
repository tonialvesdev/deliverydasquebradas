import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { orderSummary } from './avisos';
import { composeAutoReply, DEFAULT_AUTO_REPLIES, detectIntents, sanitizeAutoReplies } from './respostasAutomaticas';

const dados = {
  cliente: 'Ana',
  loja: 'Texas Burger',
  link: 'https://x.com/pedido/texas',
  horario: 'Seg a dom: 18:00 às 23:00',
  situacao: 'Agora estamos abertos!',
  entrega: 'Entregamos: taxa a partir de R$ 5,00, cerca de 40 min.',
  pagamentos: 'Pix, cartão, dinheiro',
  endereco: 'Rua A, 1 – Centro',
  pedido: 'Pedido #12\nStatus: em produção'
};
const ligado = { ...DEFAULT_AUTO_REPLIES, enabled: true };
const responder = (text: string, extra: Partial<Parameters<typeof composeAutoReply>[0]> = {}) =>
  composeAutoReply({
    settings: ligado,
    text,
    firstContact: false,
    fallbackSent: false,
    open: true,
    data: dados,
    ...extra
  });

describe('respostas automáticas (sem IA)', () => {
  it('reconhece as perguntas comuns, sem acento e sem maiúscula', () => {
    expect(detectIntents('Que horas vocês ABREM?')).toEqual(['hours']);
    expect(detectIntents('Aceita pix? Tem taxa de entrega?')).toEqual(expect.arrayContaining(['delivery', 'payment']));
    expect(detectIntents('Quero acompanhar meu pedido #12')).toEqual(['status']);
    expect(detectIntents('cadê meu pedido')).toEqual(['status']);
    expect(detectIntents('quero falar com um atendente')).toEqual(['handoff']);
  });

  it('primeira mensagem: boas-vindas com o link; loja fechada avisa', () => {
    const aberta = responder('oi', { firstContact: true });
    expect(aberta?.text).toContain('Bem-vindo(a) à Texas Burger');
    expect(aberta?.text).toContain('https://x.com/pedido/texas');
    const fechada = responder('oi', { firstContact: true, open: false });
    expect(fechada?.text).toContain('No momento estamos fechados');
  });

  it('"Quero acompanhar meu pedido" responde com o resumo e a situação', () => {
    const resposta = responder('Quero acompanhar meu pedido #12', { firstContact: true });
    expect(resposta?.text).toContain('Pedido #12');
    expect(resposta?.text).toContain('Status: em produção');
    // Quem veio acompanhar não recebe as boas-vindas nem o link do cardápio de novo.
    expect(resposta?.text).not.toContain('Bem-vindo');
    expect(resposta?.text).not.toContain('pedido/texas');
  });

  it('atendente: avisa e passa para a equipe', () => {
    expect(responder('atendente')).toEqual({ text: DEFAULT_AUTO_REPLIES.handoff, handoff: true });
  });

  it('não entendeu: responde uma vez e depois espera a equipe', () => {
    expect(responder('blablabla')?.text).toContain('responda *atendente*');
    expect(responder('blablabla', { fallbackSent: true })).toBeNull();
  });

  it('pergunta própria da loja', () => {
    const settings = sanitizeAutoReplies({
      ...ligado,
      custom: [{ keywords: 'estacionamento, vaga', reply: 'Temos estacionamento grátis.' }]
    });
    expect(
      composeAutoReply({
        settings,
        text: 'tem vaga pra carro?',
        firstContact: false,
        fallbackSent: false,
        open: true,
        data: dados
      })?.text
    ).toBe('Temos estacionamento grátis.');
  });
});

describe('resumo do pedido no WhatsApp', () => {
  it('itens, nome, endereço, pagamento com troco, total e situação', () => {
    const resumo = orderSummary({
      items: [
        {
          productId: 'p',
          name: 'Pizza Grande',
          quantity: 1,
          unitPrice: 50,
          total: 50,
          options: [{ groupId: 'g', group: 'Sabor', optionId: 'c', name: 'Calabresa', price: 0 }]
        },
        { productId: 'c', name: 'Coca-Cola 2L', quantity: 2, unitPrice: 12, total: 24 }
      ],
      customerName: 'Maria Souza',
      fulfillment: 'delivery',
      address: {
        cep: '',
        street: 'Rua das Flores',
        number: '120',
        complement: 'casa 2',
        neighborhood: 'Centro',
        city: 'Rio',
        state: 'RJ'
      },
      payment: 'cash',
      changeFor: 100,
      total: 79,
      status: 'preparing'
    } as unknown as StorefrontOrder);
    expect(resumo.replace(/ /g, ' ').split('\n')).toEqual([
      '1x Pizza Grande (Calabresa)',
      '2x Coca-Cola 2L',
      'Nome: Maria Souza',
      'Entrega: Rua das Flores, 120 – Centro (casa 2)',
      'Pagamento: Dinheiro (troco para R$ 100,00)',
      'Total: R$ 79,00',
      'Status: em produção'
    ]);
  });
});

describe('aviso de pedido entregue', () => {
  it('"Pedido entregue" na entrega e "Retirada feita" na retirada', async () => {
    const { conclusionPhrase, renderNotice, NOTICE_STEPS } = await import('./avisos');
    const texto = NOTICE_STEPS.find((step) => step.id === 'finished')!.defaultText;
    const valores = { cliente: 'Ana', pedido: '12', loja: 'Texas', conclusao: '' } as Record<string, string>;
    const entrega = renderNotice(texto, { ...valores, conclusao: conclusionPhrase('delivery') } as never);
    const retirada = renderNotice(texto, { ...valores, conclusao: conclusionPhrase('pickup') } as never);
    expect(entrega.startsWith('Pedido entregue!')).toBe(true);
    expect(retirada.startsWith('Retirada feita!')).toBe(true);
  });
});
