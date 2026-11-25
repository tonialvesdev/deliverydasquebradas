import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontDelivery, StorefrontSettings, WhatsAppMessage } from '../../src/types';
import { detectIntents } from '../../src/utils/respostasAutomaticas';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
const enviadas: string[] = [];

const loja = { id: 'b', userId: 'dono', name: 'Açaí do Tanque', city: 'Rio', state: 'RJ' } as Business;
// Área desenhada em volta do Tanque (polígono) com taxa de R$ 7,00.
const entrega = {
  id: 'b',
  businessId: 'b',
  address: null,
  zones: [
    {
      id: 'z1',
      name: 'Tanque',
      active: true,
      fee: 7,
      radiusKm: 0,
      center: [-22.915, -43.345],
      points: [
        [-22.91, -43.35],
        [-22.91, -43.34],
        [-22.92, -43.34],
        [-22.92, -43.35]
      ]
    }
  ]
} as unknown as StorefrontDelivery;
const ajustes = {
  id: 'b',
  businessId: 'b',
  slug: 'acai-do-tanque',
  enabled: true,
  acceptingOrders: true,
  deliveryEnabled: true,
  pickupEnabled: true,
  defaultDeliveryFee: 5,
  minimumOrder: 0,
  estimatedDeliveryMinutes: 40,
  estimatedPickupMinutes: 20,
  updatedAt: '2026-01-01T00:00:00.000Z'
} as StorefrontSettings;

const mensagem = (extra: Partial<WhatsAppMessage>): WhatsAppMessage => ({
  id: `m${Math.random()}`,
  businessId: 'b',
  providerId: `p${Math.random()}`,
  direction: 'incoming',
  from: '5521999990000',
  to: 'loja',
  contactName: 'Ana Lima',
  text: '',
  status: 'received',
  createdAt: new Date().toISOString(),
  ...extra
});

async function conversar(mensagens: WhatsAppMessage[]) {
  vi.resetModules();
  vi.doMock('./atendenteEnvio', () => ({
    sendBotText: async (_business: Business, _contact: string, text: string) => void enviadas.push(text)
  }));
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<Business>('businesses', [loja]);
  await repositorio.writeCollection('storefront-settings', [ajustes]);
  await repositorio.writeCollection('storefront-delivery', [entrega]);
  await repositorio.writeCollection('whatsapp-messages', mensagens);
  const { saveAutoReplies, answerWithRules } = await import('./respostasAutomaticas');
  await saveAutoReplies('b', { enabled: true });
  await answerWithRules(loja, '5521999990000', 'https://maispedidoai.tech');
  return enviadas.at(-1) ?? '';
}

beforeEach(() => {
  enviadas.length = 0;
  pasta = mkdtempSync(join(tmpdir(), 'mp-robo-local-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  vi.doUnmock('./atendenteEnvio');
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('robô: "entrega em tal lugar?"', () => {
  it('reconhece a pergunta pelo lugar e não manda a taxa genérica', () => {
    expect(detectIntents('Entrega no Tanque?')).toEqual(['area']);
    expect(detectIntents('vocês fazem entrega na Covanca?')).toContain('area');
    expect(detectIntents('qual a taxa de entrega?')).toEqual(['delivery']);
  });

  it('pede a localização', async () => {
    const resposta = await conversar([mensagem({ text: 'Boa noite, entrega no Tanque?' })]);
    expect(resposta).toContain('localização');
    expect(resposta).not.toContain('taxa a partir de');
  });

  it('localização dentro da área: sim, com a taxa da área', async () => {
    const resposta = await conversar([
      mensagem({
        text: 'Localização enviada pelo cliente',
        kind: 'location',
        location: { latitude: -22.915, longitude: -43.345 }
      })
    ]);
    expect(resposta).toContain('Entregamos sim');
    expect(resposta).toMatch(/R\$\s7,00/);
    // A localização não é confundida com "qual o endereço da loja?".
    expect(resposta).not.toContain('Estamos em');
  });

  it('localização fora da área: sinto muito', async () => {
    const resposta = await conversar([
      mensagem({
        text: 'Localização enviada pelo cliente',
        kind: 'location',
        location: { latitude: -22.99, longitude: -43.2 }
      })
    ]);
    expect(resposta).toContain('Sinto muito, não entregamos no seu endereço');
    expect(resposta).not.toContain('Entregamos sim');
  });
});
