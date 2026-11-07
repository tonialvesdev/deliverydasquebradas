import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AttemptLimiter } from './attempts';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const senha = await import('./password');
  await repositorio.writeCollection('users', [
    {
      id: 'u1',
      name: 'Ana Souza',
      email: 'ana@loja.com',
      password: senha.hashPassword('antiga123'),
      businessId: 'b1',
      createdAt: ''
    }
  ]);
  return { ...repositorio, ...senha, ...(await import('./passwordReset')) };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-senha-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});

afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
});

describe('redefinição de senha', () => {
  it('troca a senha com o link e o link só vale uma vez', async () => {
    const { createPasswordReset, findOne, redeemPasswordReset, verifyPassword } = await carregar();
    const token = await createPasswordReset('u1');
    const resultado = await redeemPasswordReset(token, 'nova-senha');
    expect(resultado).toHaveProperty('user');
    const usuario = await findOne<{ id: string; password?: string; passwordChangedAt?: string }>('users', 'u1');
    expect(verifyPassword('nova-senha', usuario?.password)).toBe(true);
    expect(usuario?.passwordChangedAt).toBeTruthy();
    expect(await redeemPasswordReset(token, 'outra-senha')).toHaveProperty('error');
  });

  it('não guarda o código em texto no banco', async () => {
    const { createPasswordReset, readCollection } = await carregar();
    const token = await createPasswordReset('u1');
    const guardados = await readCollection<{ tokenHash: string }>('password-resets');
    expect(guardados).toHaveLength(1);
    expect(JSON.stringify(guardados)).not.toContain(token);
  });

  it('recusa link vencido, link trocado por um novo e senha curta', async () => {
    const { createPasswordReset, redeemPasswordReset } = await carregar();
    const antes = new Date('2026-10-23T10:00:00Z');
    const vencido = await createPasswordReset('u1', antes);
    expect(await redeemPasswordReset(vencido, 'nova-senha', new Date('2026-10-23T11:00:01Z'))).toHaveProperty('error');

    const primeiro = await createPasswordReset('u1');
    const segundo = await createPasswordReset('u1');
    expect(await redeemPasswordReset(primeiro, 'nova-senha')).toHaveProperty('error');
    expect(await redeemPasswordReset(segundo, '123')).toEqual({ error: expect.stringMatching(/pelo menos 8/) });
    expect(await redeemPasswordReset(segundo, 'nova-senha')).toHaveProperty('user');
  });
});

describe('limite de tentativas', () => {
  it('bloqueia depois do máximo e libera quando a janela passa', () => {
    const limite = new AttemptLimiter(3, 60_000);
    const inicio = 1_000_000;
    for (let i = 0; i < 3; i++) limite.record('ip', inicio + i);
    expect(limite.blockedFor('ip', inicio + 10)).toBeGreaterThan(59_000);
    expect(limite.blockedFor('outro-ip', inicio + 10)).toBe(0);
    expect(limite.blockedFor('ip', inicio + 60_001)).toBe(0);
  });

  it('acertar a senha zera as tentativas', () => {
    const limite = new AttemptLimiter(2, 60_000);
    limite.record('ana');
    limite.record('ana');
    expect(limite.blockedFor('ana')).toBeGreaterThan(0);
    limite.reset('ana');
    expect(limite.blockedFor('ana')).toBe(0);
  });
});
