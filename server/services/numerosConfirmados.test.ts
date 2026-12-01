import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business } from '../../src/types';

const enviados: { from: string; to: string; text: string }[] = [];
let conectado = true;
vi.mock('./whatsapp', () => ({
  getConnectionForBusiness: async () => (conectado ? { provider: 'web' } : null),
  sendWhatsAppText: async (from: string, to: string, text: string) => {
    enviados.push({ from, to, text });
    return 'msg-1';
  }
}));

let pasta: string;
let fechar: (() => void) | undefined;
const originais = { dir: process.env.DELIVERYDQ_DATA_DIR, secret: process.env.SESSION_SECRET };

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-numeros-'));
  process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  enviados.length = 0;
  conectado = true;
});
afterEach(() => {
  fechar?.();
  rmSync(pasta, { recursive: true, force: true });
  if (originais.dir === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
  else process.env.DELIVERYDQ_DATA_DIR = originais.dir;
  if (originais.secret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originais.secret;
});

const loja = { id: 'b1', name: 'Texas Burger', whatsapp: '(21) 3333-4444' } as Business;

async function carregar() {
  vi.resetModules();
  const repo = await import('../database/repository');
  fechar = repo.closeDatabases;
  await repo.writeCollection('businesses', [loja]);
  return { ...repo, ...(await import('./numerosConfirmados')) };
}

const codigoEnviado = () => enviados.at(-1)!.text.match(/\*(\d{6})\*/)![1];

describe('número travado, só muda com código pelo WhatsApp', () => {
  it('manda o código ao número novo e, certo, grava o número confirmado', async () => {
    const m = await carregar();
    const pedido = await m.requestPhoneCode(loja, 'owner', '21 97031-6482');
    expect(pedido.phone).toBe('(21) 97031-6482');
    expect(enviados[0]).toMatchObject({ from: 'b1', to: '5521970316482' });
    expect(enviados[0].text).toContain('WhatsApp do responsável de Texas Burger');

    const atualizada = await m.confirmPhoneCode(loja, 'owner', codigoEnviado());
    expect(atualizada).toMatchObject({
      ownerWhatsapp: '(21) 97031-6482',
      ownerAlerts: { dailyReport: true, cancellations: true }
    });
    expect(atualizada.ownerWhatsappVerifiedAt).toBeTruthy();
    // Usado: não vale de novo.
    await expect(m.confirmPhoneCode(loja, 'owner', codigoEnviado())).rejects.toMatchObject({ status: 404 });
  });

  it('código errado conta tentativas e bloqueia na quinta', async () => {
    const m = await carregar();
    await m.requestPhoneCode(loja, 'store', '21970316482');
    const certo = codigoEnviado();
    const errado = certo === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1)
      await expect(m.confirmPhoneCode(loja, 'store', errado)).rejects.toThrow(/Código errado/);
    await expect(m.confirmPhoneCode(loja, 'store', errado)).rejects.toThrow(/Peça outro código/);
    await expect(m.confirmPhoneCode(loja, 'store', certo)).rejects.toMatchObject({ status: 429 });
  });

  it('código vence em 10 minutos e não dá para pedir outro em menos de 1 minuto', async () => {
    const m = await carregar();
    const agora = Date.now();
    await m.requestPhoneCode(loja, 'store', '21970316482', agora);
    await expect(m.requestPhoneCode(loja, 'store', '21970316482', agora + 10_000)).rejects.toMatchObject({
      status: 429
    });
    await expect(m.confirmPhoneCode(loja, 'store', codigoEnviado(), agora + 11 * 60_000)).rejects.toMatchObject({
      status: 410
    });
  });

  it('sem WhatsApp conectado, explica o que fazer', async () => {
    const m = await carregar();
    conectado = false;
    await expect(m.requestPhoneCode(loja, 'owner', '21970316482')).rejects.toMatchObject({ status: 409 });
  });

  it('número inválido é recusado', async () => {
    const m = await carregar();
    await expect(m.requestPhoneCode(loja, 'owner', '1234')).rejects.toThrow(/válido/);
  });

  it('WhatsApp confirmado da loja não muda pela edição comum', async () => {
    const m = await carregar();
    const confirmada = { ...loja, whatsapp: '(21) 97031-6482', whatsappVerifiedAt: '2026-11-21T10:00:00Z' };
    expect(m.storePhoneLocked(confirmada, '21 97031-6482')).toBe(false);
    expect(m.storePhoneLocked(confirmada, '(21) 99999-0000')).toBe(true);
    expect(m.storePhoneLocked(loja, '(21) 99999-0000')).toBe(false);
  });
});
