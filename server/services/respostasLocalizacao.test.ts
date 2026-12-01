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
  await answerWithRules(loja, '5521999990000', 'https://deliverydasquebradas.maispedidoai.tech');
  return enviadas.at(-1) ?? '';
}

beforeEach(() => {
  enviadas.length = 0;
  pasta = mkdtempSync(join(tmpdir(), 'mp-robo-local-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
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

describe('robô: entrega pelo CEP', () => {
  // BrasilAPI simulada como a de verdade: para muitos CEPs a coordenada é o Centro do Rio (lugar errado). O ponto
  // certo vem da rua no mapa (Nominatim simulado): a Rua do Tanque fica dentro da área, a Rua do Centro fora.
  const centroDoRio = { coordinates: { latitude: '-22.90642', longitude: '-43.18223' } };
  const ceps: Record<string, unknown> = {
    '22730000': {
      street: 'Rua do Tanque',
      neighborhood: 'Tanque',
      city: 'Rio de Janeiro',
      state: 'RJ',
      location: centroDoRio
    },
    '20040002': {
      street: 'Rua do Centro',
      neighborhood: 'Centro',
      city: 'Rio de Janeiro',
      state: 'RJ',
      location: centroDoRio
    }
  };
  const ruas: Record<string, { lat: string; lon: string }> = {
    'Rua do Tanque': { lat: '-22.915', lon: '-43.345' },
    'Rua do Centro': { lat: '-22.9', lon: '-43.17' }
  };
  const consultados: string[] = [];
  beforeEach(() => {
    consultados.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      const endereco = String(url);
      consultados.push(endereco);
      if (endereco.includes('nominatim')) {
        const busca = new URL(endereco).searchParams;
        const rua = Object.keys(ruas).find((nome) => (busca.get('street') ?? busca.get('q') ?? '').includes(nome));
        return new Response(JSON.stringify(rua ? [{ ...ruas[rua], display_name: rua }] : []), { status: 200 });
      }
      const cep = endereco.split('/').pop()!;
      return ceps[cep] ? new Response(JSON.stringify(ceps[cep]), { status: 200 }) : new Response('{}', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('"vocês entregam?" com áreas cadastradas pede o CEP ou a localização (não a taxa genérica)', async () => {
    const resposta = await conversar([mensagem({ text: 'Vocês entregam? qual a taxa?' })]);
    expect(resposta).toContain('CEP');
    expect(resposta).toContain('localização');
    expect(resposta).not.toContain('taxa a partir de');
  });

  it('quem só pergunta da retirada recebe o texto de entrega e retirada', async () => {
    const resposta = await conversar([mensagem({ text: 'posso retirar no local?' })]);
    expect(resposta).toContain('Retirada no local');
  });

  it('CEP dentro da área: sim, com a taxa da área', async () => {
    const resposta = await conversar([mensagem({ text: 'meu cep é 22730-000' })]);
    expect(resposta).toContain('Entregamos sim');
    expect(resposta).toMatch(/R\$\s7,00/);
    // O ponto veio da rua do CEP no mapa, não da coordenada genérica da BrasilAPI (Centro do Rio).
    expect(consultados[0]).toBe('https://brasilapi.com.br/api/cep/v2/22730000');
    expect(consultados[1]).toContain('nominatim.openstreetmap.org');
    expect(consultados.join(' ')).not.toContain('Ana');
  });

  it('CEP fora da área: sinto muito, com a carinha triste', async () => {
    const resposta = await conversar([mensagem({ text: '20040002' })]);
    expect(resposta).toContain('Sinto muito, não entregamos no seu endereço. 😢');
  });

  it('CEP que não existe: pede para conferir ou mandar a localização', async () => {
    const resposta = await conversar([mensagem({ text: 'cep 99999-999' })]);
    expect(resposta).toContain('Não encontrei esse CEP');
    expect(resposta).not.toContain('Sinto muito');
  });

  it('telefone ou preço não são confundidos com CEP', async () => {
    const { findCep } = await import('../../src/utils/respostasAutomaticas');
    expect(findCep('meu cep é 22730-000')).toBe('22730000');
    expect(findCep('22.730-000')).toBe('22730000');
    expect(findCep('liga no 21999990000')).toBeUndefined();
    expect(findCep('R$ 49,90')).toBeUndefined();
  });

  it('loja que nunca mudou os textos recebe os novos; texto da loja fica como está', async () => {
    const { sanitizeAutoReplies } = await import('../../src/utils/respostasAutomaticas');
    const antigos = sanitizeAutoReplies({
      deliveryArea:
        'Me manda a sua localização por aqui (no clipe 📎 → Localização) que eu confiro se entregamos no seu endereço. 📍',
      deliveryNo: 'Sinto muito, não entregamos no seu endereço. 😕'
    });
    expect(antigos.deliveryArea).toContain('CEP');
    expect(antigos.deliveryNo).toBe('Sinto muito, não entregamos no seu endereço. 😢');
    expect(sanitizeAutoReplies({ deliveryNo: 'Ainda não chegamos aí!' }).deliveryNo).toBe('Ainda não chegamos aí!');
  });
});
