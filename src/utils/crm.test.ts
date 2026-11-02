import { describe, expect, it } from 'vitest';
import { cleanTags, lifecycleStage, metaLeadContact, phoneKey, whatsappLink } from './crm';

const hoje = new Date('2026-10-23T12:00:00Z');
const diasAtras = (dias: number) => new Date(hoje.getTime() - dias * 86_400_000).toISOString();

describe('etapa do cliente', () => {
  it('primeiro pedido, recorrente e recuperado entre quem pediu nos últimos 30 dias', () => {
    expect(lifecycleStage([diasAtras(3)], hoje)).toEqual({ stage: 'first', daysSinceLast: 3 });
    expect(lifecycleStage([diasAtras(20), diasAtras(5)], hoje).stage).toBe('recurring');
    expect(lifecycleStage([diasAtras(120), diasAtras(2)], hoje).stage).toBe('recovered');
  });

  it('em risco depois de 30 dias e inativo depois de 60', () => {
    expect(lifecycleStage([diasAtras(40), diasAtras(31)], hoje)).toEqual({ stage: 'at_risk', daysSinceLast: 31 });
    expect(lifecycleStage([diasAtras(61)], hoje).stage).toBe('inactive');
    expect(lifecycleStage([], hoje).stage).toBe('inactive');
  });

  it('a ordem das datas não importa', () => {
    expect(lifecycleStage([diasAtras(2), diasAtras(120)], hoje).stage).toBe('recovered');
  });
});

describe('contato', () => {
  it('trata o mesmo telefone com e sem o 55 do Brasil', () => {
    expect(phoneKey('+55 21 98888-1111')).toBe(phoneKey('(21) 98888-1111'));
    expect(phoneKey('5521988881111')).toBe('21988881111');
    expect(phoneKey('(55) 3333-4444')).toBe('5533334444');
  });

  it('monta o link do WhatsApp com DDI do Brasil quando falta', () => {
    expect(whatsappLink('(21) 98888-1111')).toBe('https://wa.me/5521988881111');
    expect(whatsappLink('+55 21 98888-1111', 'Oi, tudo bem?')).toBe(
      'https://wa.me/5521988881111?text=Oi%2C%20tudo%20bem%3F'
    );
    expect(whatsappLink('123')).toBe('');
  });

  it('acha nome, telefone e e-mail nos campos da Meta', () => {
    expect(metaLeadContact({ full_name: 'Ana Souza', phone_number: '+5521988881111', email: 'ana@x.com' })).toEqual({
      name: 'Ana Souza',
      phone: '+5521988881111',
      email: 'ana@x.com'
    });
    expect(metaLeadContact({ 'Primeiro nome': 'Bruno', sobrenome: 'Lima', Telefone: '21 97777-2222' })).toMatchObject({
      name: 'Bruno Lima',
      phone: '21 97777-2222'
    });
    expect(metaLeadContact({}).name).toBe('Lead sem nome');
  });

  it('limpa as etiquetas', () => {
    expect(cleanTags([' VIP ', 'vip', 'Alérgico a camarão', 3, '', 'x'.repeat(40)])).toEqual([
      'VIP',
      'Alérgico a camarão',
      'x'.repeat(24)
    ]);
    expect(cleanTags('VIP')).toEqual([]);
  });
});
