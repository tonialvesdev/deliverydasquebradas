import { afterEach, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { getMetaServerMissing, mapMetaLeadFields, normalizeMetaId, verifyMetaSignature } from './meta';

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('integração Meta', () => {
  it('normaliza identificadores sem aceitar caracteres externos', () => {
    expect(normalizeMetaId('Pixel 123.456-789')).toBe('123456789');
    expect(normalizeMetaId(undefined)).toBe('');
  });

  it('transforma os campos de Lead Ads em dados utilizáveis pelo CRM', () => {
    expect(
      mapMetaLeadFields([
        { name: 'full_name', values: ['Marina Costa'] },
        { name: 'phone_number', values: ['+55 11 99999-0000'] },
        { name: 'interesses', values: ['delivery', 'promoções'] }
      ])
    ).toEqual({
      full_name: 'Marina Costa',
      phone_number: '+55 11 99999-0000',
      interesses: 'delivery, promoções'
    });
  });

  it('valida a assinatura oficial do webhook com o App Secret', () => {
    process.env.META_APP_SECRET = 'segredo-de-teste';
    const body = Buffer.from('{"object":"page"}');
    const signature = `sha256=${createHmac('sha256', process.env.META_APP_SECRET).update(body).digest('hex')}`;

    expect(verifyMetaSignature(body, signature)).toBe(true);
    expect(verifyMetaSignature(Buffer.from('{"object":"alterado"}'), signature)).toBe(false);
  });

  it('informa todas as configurações necessárias do servidor', () => {
    delete process.env.META_APP_SECRET;
    delete process.env.META_GRAPH_VERSION;
    delete process.env.WHATSAPP_GRAPH_VERSION;
    delete process.env.META_LEADS_VERIFY_TOKEN;
    delete process.env.META_TOKEN_ENCRYPTION_KEY;
    delete process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY;
    delete process.env.META_PUBLIC_BASE_URL;

    expect(getMetaServerMissing()).toEqual([
      'META_APP_SECRET',
      'META_GRAPH_VERSION',
      'META_LEADS_VERIFY_TOKEN',
      'META_TOKEN_ENCRYPTION_KEY',
      'META_PUBLIC_BASE_URL'
    ]);
  });
});
