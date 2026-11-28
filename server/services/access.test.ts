import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Business, Subscription, User } from '../../src/types';

let directory = '';
const user: User = {
  id: 'user-1',
  name: 'Cliente',
  email: 'cliente@teste.com',
  businessId: 'business-1',
  createdAt: '2026-01-01T00:00:00.000Z'
};
const newUser: User = { ...user, id: 'user-2', createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString() };

async function services() {
  const repository = await import('../database/repository');
  const access = await import('./access');
  return { ...repository, ...access };
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'maispedido-access-'));
  process.env.MAISPEDIDO_DATA_DIR = directory;
  process.env.COBRAR_PLANOS = '1';
});
afterEach(async () => {
  // No Windows o arquivo do banco não pode ser apagado enquanto estiver aberto.
  (await import('../database/repository')).closeDatabases();
  delete process.env.MAISPEDIDO_DATA_DIR;
  delete process.env.COBRAR_PLANOS;
  rmSync(directory, { recursive: true, force: true });
});

function subscription(
  planId: Subscription['planId'],
  status: Subscription['status'] = 'active',
  currentPeriodEndsAt = '2099-01-01T00:00:00.000Z'
): Subscription {
  const now = new Date().toISOString();
  return { id: `${planId}-1`, userId: user.id, planId, status, createdAt: now, updatedAt: now, currentPeriodEndsAt };
}

describe('acesso às IAs', () => {
  it('libera só as IAs básicas sem o plano CRM AI', async () => {
    const { writeCollection, authorizeAgent, getAccessSummary } = await services();
    await writeCollection('subscriptions', [subscription('crm')]);
    const summary = await getAccessSummary(user);
    expect(summary.agents.find((agent) => agent.id === 'bia')).toMatchObject({ available: true, access: 'free' });
    expect(summary.agents.find((agent) => agent.id === 'nina')).toMatchObject({
      available: false,
      upgradeMessage: 'Disponível no plano CRM AI.'
    });
    await expect(authorizeAgent(user, 'delivery_diagnostic')).resolves.toMatchObject({ allowed: true });
    await expect(authorizeAgent(user, 'nina')).resolves.toMatchObject({ allowed: false, status: 403 });
  });

  it('Leo e Bia fora do CRM AI têm limite por mês (o Diagnóstico, que não usa IA, não)', async () => {
    const { writeCollection, getAccessSummary, authorizeAgent, consumeAgentUsage } = await services();
    const agente = async (id: string) => (await getAccessSummary(user)).agents.find((item) => item.id === id);
    await writeCollection('subscriptions', [subscription('essential')]);
    expect(await agente('leo')).toMatchObject({ available: true, limit: 30, remaining: 30 });
    expect(await agente('delivery_diagnostic')).toMatchObject({ limit: null });
    await writeCollection('subscriptions', [subscription('crm')]);
    expect(await agente('bia')).toMatchObject({ limit: 80 });
    await writeCollection('subscriptions', [subscription('crm_ai')]);
    expect(await agente('leo')).toMatchObject({ access: 'advanced', limit: 80 });
    await writeCollection('subscriptions', [subscription('essential')]);
    for (let i = 0; i < 30; i++) await consumeAgentUsage(user.id, 'leo');
    await expect(authorizeAgent(user, 'leo')).resolves.toMatchObject({ allowed: false, status: 429 });
  });

  it('o tráfego pago não libera agentes', async () => {
    const { writeCollection, authorizeAgent } = await services();
    await writeCollection('subscriptions', [subscription('traffic_management')]);
    await expect(authorizeAgent(user, 'nina')).resolves.toMatchObject({ allowed: false, status: 403 });
  });

  it('libera o CRM AI e respeita o limite configurado', async () => {
    const { writeCollection, authorizeAgent, consumeAgentUsage } = await services();
    await writeCollection('subscriptions', [{ ...subscription('crm_ai'), limits: { delivery_diagnostic: 1 } }]);
    await expect(authorizeAgent(user, 'max')).resolves.toMatchObject({ allowed: true });
    await expect(authorizeAgent(user, 'bruno')).resolves.toMatchObject({ allowed: true });
    await consumeAgentUsage(user.id, 'delivery_diagnostic');
    await expect(authorizeAgent(user, 'delivery_diagnostic')).resolves.toMatchObject({ allowed: false, status: 429 });
  });
});

describe('planos do sistema', () => {
  it('conta nova testa o plano CRM, sem IA avançada', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    const summary = await getAccessSummary(newUser);
    expect(summary).toMatchObject({ plan: 'crm', planStatus: 'trial', features: ['operations', 'crm'] });
    expect(Date.parse(summary.trialEndsAt!) - Date.parse(newUser.createdAt)).toBe(14 * 86_400_000);
    expect(summary.agents.find((agent) => agent.id === 'nina')?.available).toBe(false);
  });

  it('depois do teste, sem plano, nada fica liberado', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    expect(await getAccessSummary(user)).toMatchObject({ plan: null, planStatus: 'none', features: [] });
  });

  it('o maior plano ativo vale e o vencido conta como expirado', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', [
      subscription('essential'),
      { ...subscription('crm_ai'), id: 'x', currentPeriodEndsAt: '2026-01-01T00:00:00.000Z' }
    ]);
    expect(await getAccessSummary(user)).toMatchObject({
      plan: 'essential',
      planStatus: 'active',
      features: ['operations']
    });
    await writeCollection('subscriptions', [subscription('crm', 'active', '2026-01-01T00:00:00.000Z')]);
    expect(await getAccessSummary(user)).toMatchObject({ plan: null, planStatus: 'expired', features: [] });
  });

  it('o administrador tem tudo', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    expect(await getAccessSummary({ ...user, role: 'admin' })).toMatchObject({
      plan: 'crm_ai',
      features: ['operations', 'crm', 'ai']
    });
  });

  it('sem COBRAR_PLANOS a operação e o CRM ficam liberados', async () => {
    delete process.env.COBRAR_PLANOS;
    const { writeCollection, getAccessSummary, businessFeatures } = await services();
    await writeCollection('subscriptions', []);
    expect(await getAccessSummary(user)).toMatchObject({ enforced: false, features: ['operations', 'crm'] });
    expect(await businessFeatures('qualquer')).toEqual(['operations', 'crm', 'ai']);
  });

  it('recursos do dono do estabelecimento para o cardápio público', async () => {
    const { writeCollection, businessFeatures } = await services();
    await writeCollection<User>('users', [user]);
    await writeCollection<Business>('businesses', [{ id: 'business-1', userId: user.id } as Business]);
    await writeCollection('subscriptions', [subscription('essential')]);
    expect(await businessFeatures('business-1')).toEqual(['operations']);
    await writeCollection('subscriptions', []);
    expect(await businessFeatures('business-1')).toEqual([]);
    expect(await businessFeatures('nao-existe')).toEqual([]);
  });
});
