import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AbandonedCheckout, WhatsAppMessage } from '../../src/types';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;

const DIA = 86_400_000;
const agora = Date.parse('2026-11-05T12:00:00.000Z');
const CPF_VALIDO = '529.982.247-25';
const diasAtras = (dias: number) => new Date(agora - dias * DIA).toISOString();

const mensagem = (id: string, dias: number, extra: Partial<WhatsAppMessage> = {}) =>
  ({
    id,
    businessId: 'b',
    providerId: id,
    direction: 'incoming',
    from: '5521988887777',
    to: 'loja',
    text: 'oi',
    status: 'received',
    createdAt: diasAtras(dias),
    ...extra
  }) as WhatsAppMessage;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const retencao = await import('./retencaoDados');
  const mensagens = () => repositorio.readCollection<WhatsAppMessage>('whatsapp-messages');
  return { repositorio, retencao, mensagens };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-retencao-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('tempo de guarda (LGPD)', () => {
  it('sem configuração, conversa com mais de 180 dias é apagada, e a mais nova fica', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection('whatsapp-messages', [mensagem('velha', 181), mensagem('nova', 179)]);
    expect(await c.retencao.runDataRetention(agora)).toMatchObject({ messagesRemoved: 1 });
    expect((await c.mensagens()).map((item) => item.id)).toEqual(['nova']);
  });

  it('o prazo vale por loja', async () => {
    const c = await iniciar();
    await c.retencao.saveRetentionSettings('b', 30);
    await c.repositorio.writeCollection('whatsapp-messages', [
      mensagem('da-loja-b', 40),
      mensagem('da-loja-c', 40, { businessId: 'c' })
    ]);
    await c.retencao.runDataRetention(agora);
    expect((await c.mensagens()).map((item) => item.id)).toEqual(['da-loja-c']);
  });

  it('só aceita os prazos oferecidos', async () => {
    const c = await iniciar();
    for (const invalido of [0, -1, 7, 99999, '180', null])
      expect(await c.retencao.saveRetentionSettings('b', invalido)).toBeNull();
    expect(await c.retencao.retentionSettingsFor('b')).toEqual({ conversationDays: 180 });
    await c.retencao.saveRetentionSettings('b', 365);
    expect(await c.retencao.retentionSettingsFor('b')).toEqual({ conversationDays: 365 });
  });

  it('CPF digitado na conversa é mascarado depois de 24 horas, e o resto do texto fica', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection('whatsapp-messages', [
      mensagem('antiga', 2, { text: `meu cpf é ${CPF_VALIDO} tá?` }),
      mensagem('sem-pontos', 2, { text: '52998224725' }),
      mensagem('recente', 0.5, { text: CPF_VALIDO })
    ]);
    expect(await c.retencao.runDataRetention(agora)).toMatchObject({ cpfsMasked: 2 });
    const textos = Object.fromEntries((await c.mensagens()).map((item) => [item.id, item.text]));
    expect(textos.antiga).toBe('meu cpf é ***.***.***-** tá?');
    expect(textos['sem-pontos']).toBe('***.***.***-**');
    expect(textos.recente).toBe(CPF_VALIDO);
  });

  it('telefone e outros números não são confundidos com CPF', async () => {
    const c = await iniciar();
    expect(c.retencao.maskCpf('me liga no 21988887777')).toBe('me liga no 21988887777');
    expect(c.retencao.maskCpf('pedido 123.456.789-00')).toBe('pedido 123.456.789-00');
  });

  it('checkout abandonado sai depois de 90 dias', async () => {
    const c = await iniciar();
    const checkout = (id: string, dias: number) => ({ id, businessId: 'b', updatedAt: diasAtras(dias) });
    await c.repositorio.writeCollection('abandoned-checkouts', [checkout('velho', 91), checkout('novo', 89)]);
    expect(await c.retencao.runDataRetention(agora)).toMatchObject({ checkoutsRemoved: 1 });
    const restantes = await c.repositorio.readCollection<AbandonedCheckout>('abandoned-checkouts');
    expect(restantes.map((item) => item.id)).toEqual(['novo']);
  });

  it('pedidos não são apagados: são registros financeiros', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection('storefront-orders', [
      { id: 'antigo', businessId: 'b', createdAt: diasAtras(900) }
    ]);
    await c.retencao.runDataRetention(agora);
    expect(await c.repositorio.readCollection('storefront-orders')).toHaveLength(1);
  });

  it('sem nada para fazer, não grava nada', async () => {
    const c = await iniciar();
    await c.repositorio.writeCollection('whatsapp-messages', [mensagem('nova', 1)]);
    expect(await c.retencao.runDataRetention(agora)).toEqual({
      messagesRemoved: 0,
      cpfsMasked: 0,
      checkoutsRemoved: 0
    });
  });
});
