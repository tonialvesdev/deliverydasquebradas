import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business } from '../../src/types';

/** Cashback só para o dono do número: código pelo WhatsApp e passe assinado. */
const enviados: { phone: string; text: string }[] = [];
let conectado = true;
vi.mock('./numerosConfirmados', () => ({
  codeSender: async () =>
    conectado ? async (phone: string, text: string) => void enviados.push({ phone, text }) : null
}));

const ambiente = { ...process.env };
let pasta: string;
let fechar: (() => Promise<void>) | undefined;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-cashback-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  delete process.env.DATABASE_URL;
  enviados.length = 0;
  conectado = true;
});
afterEach(async () => {
  await fechar?.();
  process.env = { ...ambiente };
  rmSync(pasta, { recursive: true, force: true });
});

const loja = { id: 'b1', name: 'Pizzaria Bella' } as Business;

async function modulo() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return import('./cashbackCodigo');
}

describe('código do cashback', () => {
  it('manda o código, recusa o errado e devolve um passe que só vale para aquele número', async () => {
    const { requestCashbackCode, confirmCashbackCode, cashbackPassValid } = await modulo();
    const agora = Date.parse('2026-11-23T20:00:00Z');
    await requestCashbackCode(loja, '(21) 98888-7777', agora);
    expect(enviados[0].phone).toBe('5521988887777');
    const codigo = /\*(\d{6})\*/.exec(enviados[0].text)![1];
    const errado = codigo === '000000' ? '111111' : '000000';
    await expect(confirmCashbackCode('b1', '21988887777', errado, agora)).rejects.toThrow(/Código errado/);
    const { pass } = await confirmCashbackCode('b1', '21988887777', codigo, agora);
    expect(cashbackPassValid('b1', '5521988887777', pass, agora)).toBe(true);
    // Outro número, outra loja ou passe vencido: não vale.
    expect(cashbackPassValid('b1', '21977776666', pass, agora)).toBe(false);
    expect(cashbackPassValid('b2', '21988887777', pass, agora)).toBe(false);
    expect(cashbackPassValid('b1', '21988887777', pass, agora + 3 * 3_600_000)).toBe(false);
    expect(cashbackPassValid('b1', '21988887777', 'qualquer.coisa', agora)).toBe(false);
    // O código já usado não serve de novo.
    await expect(confirmCashbackCode('b1', '21988887777', codigo, agora)).rejects.toThrow(/Peça um código/);
  });

  it('espera 1 minuto para mandar outro e avisa quando a loja não tem WhatsApp conectado', async () => {
    const { requestCashbackCode } = await modulo();
    const agora = Date.parse('2026-11-23T20:00:00Z');
    await requestCashbackCode(loja, '21988887777', agora);
    await expect(requestCashbackCode(loja, '21988887777', agora + 10_000)).rejects.toThrow(/Aguarde/);
    conectado = false;
    await expect(requestCashbackCode(loja, '21966665555', agora)).rejects.toThrow(/não confirma o cashback/);
  });
});
