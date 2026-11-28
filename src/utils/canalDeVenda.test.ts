import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { salesByChannel, salesChannel } from './canalDeVenda';
import { detectSocialOrigin } from './origemCliente';

const pedido = (parcial: Partial<StorefrontOrder>) =>
  ({ status: 'finished', total: 50, createdAt: '2026-11-20T12:00:00Z', ...parcial }) as StorefrontOrder;

describe('plataforma da venda', () => {
  it('iFood e 99Food vêm antes da rede social, que vem antes do canal', () => {
    expect(salesChannel({ source: 'ifood' })).toBe('ifood');
    expect(salesChannel({ source: 'pdv', marketplace: '99food' })).toBe('99food');
    expect(salesChannel({ source: 'site', socialOrigin: 'instagram' })).toBe('instagram');
    expect(salesChannel({ source: 'whatsapp' })).toBe('whatsapp');
    expect(salesChannel({})).toBe('site');
  });

  it('soma as vendas por plataforma no período, sem cancelados nem valor a confirmar', () => {
    const since = Date.parse('2026-11-01T00:00:00Z');
    expect(
      salesByChannel(
        [
          pedido({ source: 'ifood', total: 70.1 }),
          pedido({ source: 'ifood', total: 29.9 }),
          pedido({ source: 'pdv', marketplace: '99food', total: 40 }),
          pedido({ source: 'site', socialOrigin: 'instagram', total: 60 }),
          pedido({ source: 'site', total: 30, status: 'cancelled' }),
          pedido({ source: 'whatsapp', total: 0, totalPending: true }),
          pedido({ source: 'pdv', total: 25, createdAt: '2026-10-01T12:00:00Z' })
        ],
        since
      )
    ).toEqual([
      { channel: 'instagram', orders: 1, revenue: 60 },
      { channel: 'ifood', orders: 2, revenue: 100 },
      { channel: '99food', orders: 1, revenue: 40 }
    ]);
  });
});

describe('origem do cliente no cardápio', () => {
  const sem = { search: '', referrer: '', userAgent: 'Mozilla/5.0' };
  it('reconhece o Instagram e o Facebook pelo link, pela página de onde veio e pelo app', () => {
    expect(detectSocialOrigin({ ...sem, search: '?utm_source=ig&utm_medium=paid' })).toEqual({
      network: 'instagram',
      ad: true
    });
    expect(detectSocialOrigin({ ...sem, search: '?utm_source=facebook&utm_medium=cpc' })).toEqual({
      network: 'facebook',
      ad: true
    });
    expect(detectSocialOrigin({ ...sem, referrer: 'https://l.instagram.com/' })).toEqual({
      network: 'instagram',
      ad: false
    });
    expect(detectSocialOrigin({ ...sem, referrer: 'https://lm.facebook.com/l.php' })?.network).toBe('facebook');
    expect(detectSocialOrigin({ ...sem, userAgent: 'Mozilla/5.0 (iPhone) Instagram 312.0' })?.network).toBe(
      'instagram'
    );
    expect(detectSocialOrigin({ ...sem, userAgent: 'Mozilla/5.0 [FBAN/FBIOS;FBAV/450.0]' })?.network).toBe('facebook');
    expect(detectSocialOrigin({ ...sem, search: '?fbclid=abc' })).toEqual({ network: 'facebook', ad: false });
  });

  it('sem pista de rede social, não marca nada', () => {
    expect(detectSocialOrigin(sem)).toBeUndefined();
    expect(detectSocialOrigin({ ...sem, referrer: 'https://www.google.com/', search: '?utm_source=google' })).toBe(
      undefined
    );
    expect(detectSocialOrigin({ ...sem, search: '?utm_source=metadados' })).toBeUndefined();
  });
});
