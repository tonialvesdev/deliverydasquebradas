import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontOrder, User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [
    { id: 'ana', name: 'Ana', email: 'ana@ddq.test', staffRole: 'attendant' } as User,
    { id: 'fabi', name: 'Fabi', email: 'fabi@ddq.test', staffRole: 'finance' } as User
  ]);
  await repositorio.writeCollection<Business>('businesses', [
    { id: 'a', userId: 'dono', name: 'Burguer do Zé' } as Business
  ]);
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
    {
      id: 'p1',
      businessId: 'a',
      subtotal: 100,
      total: 108,
      status: 'finished',
      marketplace: true,
      commissionPercent: 12,
      createdAt: new Date().toISOString()
    } as StorefrontOrder
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (quem: string, caminho: string, metodo = 'GET', corpo?: unknown) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-session-token': createSession(quem) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json().catch(() => null) };
  };
  return { chamar };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-central-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('Central: quem vê dinheiro', () => {
  it('atendimento vê só o operacional; financeiro vê vendas, comissão e o fechamento', async () => {
    const { chamar } = await iniciar();

    const visaoAna = await chamar('ana', '/api/marketplace/admin/visao-geral');
    expect(visaoAna.status).toBe(200);
    expect(visaoAna.corpo.hoje).toBeNull();
    expect(visaoAna.corpo.lojas.cadastradas).toBe(1);
    const lojasAna = await chamar('ana', '/api/marketplace/admin/lojas');
    expect(lojasAna.corpo.veDinheiro).toBe(false);
    expect(lojasAna.corpo.lojas[0].ultimos30).toEqual({ pedidos: 1 });
    expect(lojasAna.corpo.lojas[0]).not.toHaveProperty('percentualHoje');
    expect((await chamar('ana', '/api/marketplace/admin/fechamento')).status).toBe(403);
    expect((await chamar('ana', '/api/marketplace/admin/lojas/a/comissao', 'PUT', { percentual: 5 })).status).toBe(403);

    const visaoFabi = await chamar('fabi', '/api/marketplace/admin/visao-geral');
    expect(visaoFabi.corpo.hoje).toEqual({ pedidos: 1, vendas: 108, comissao: 12 });
    const lojasFabi = await chamar('fabi', '/api/marketplace/admin/lojas');
    expect(lojasFabi.corpo.lojas[0]).toMatchObject({ percentualHoje: 12, ultimos30: { comissao: 12 } });
    expect((await chamar('fabi', '/api/marketplace/admin/lojas/a/comissao', 'PUT', { percentual: 8 })).status).toBe(
      200
    );
    expect((await chamar('fabi', '/api/marketplace/admin/lojas')).corpo.lojas[0]).toMatchObject({
      percentualHoje: 8,
      percentualProprio: 8,
      // O pedido já feito guarda os 12% da hora.
      ultimos30: { comissao: 12 }
    });
    const fechamento = await chamar('fabi', '/api/marketplace/admin/fechamento');
    expect(fechamento.status).toBe(200);
    expect(fechamento.corpo.fechado).toBe(false);
    // Mês corrente não é cobrado.
    const mes = fechamento.corpo.mes as string;
    expect(
      (await chamar('fabi', `/api/marketplace/admin/fechamento/a/${mes}`, 'PATCH', { situacao: 'pago' })).status
    ).toBe(400);
    // Financeiro não mexe na equipe nem no padrão do app.
    expect((await chamar('fabi', '/api/admin/staff')).status).toBe(403);
    expect((await chamar('fabi', '/api/marketplace/admin', 'PUT', { commissionPercent: 20 })).status).toBe(403);
  });
});
