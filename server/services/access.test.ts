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
  it('cada plano libera as IAs dele', async () => {
    const { writeCollection, authorizeAgent, getAccessSummary } = await services();
    await writeCollection('subscriptions', [subscription('essential')]);
    let summary = await getAccessSummary(user);
    expect(summary.agents.find((agent) => agent.id === 'bia')).toMatchObject({ available: true, access: 'free' });
    expect(summary.agents.find((agent) => agent.id === 'nina')).toMatchObject({
      available: false,
      upgradeMessage: 'Disponível a partir do plano CRM.'
    });
    await expect(authorizeAgent(user, 'delivery_diagnostic')).resolves.toMatchObject({ allowed: true });
    await expect(authorizeAgent(user, 'nina')).resolves.toMatchObject({ allowed: false, status: 403 });

    await writeCollection('subscriptions', [subscription('crm')]);
    summary = await getAccessSummary(user);
    const no = (id: string) => summary.agents.find((agent) => agent.id === id);
    expect(no('nina')).toMatchObject({ available: true, limit: 50 });
    expect(no('bruno')).toMatchObject({ available: true, limit: 30 });
    expect(no('lia')).toMatchObject({ available: true, limit: 15 });
    expect(no('max')).toMatchObject({ available: false, upgradeMessage: 'Disponível no plano CRM AI.' });
    expect(no('dante')).toMatchObject({ available: false });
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
    expect(await agente('leo')).toMatchObject({ access: 'advanced', limit: 150 });
    expect(await agente('nina')).toMatchObject({ limit: 100 });
    expect(await agente('lia')).toMatchObject({ limit: 60 });
    expect(await agente('bruno')).toMatchObject({ limit: 60 });
    expect(await agente('max')).toMatchObject({ limit: 40 });
    expect(await agente('delivery_diagnostic')).toMatchObject({ limit: null });
    await writeCollection('subscriptions', [subscription('essential')]);
    for (let i = 0; i < 30; i++) await consumeAgentUsage(user.id, 'leo');
    await expect(authorizeAgent(user, 'leo')).resolves.toMatchObject({ allowed: false, status: 429 });
  });

  it('o tráfego pago não libera agentes', async () => {
    const { writeCollection, authorizeAgent } = await services();
    await writeCollection('subscriptions', [subscription('traffic_management')]);
    await expect(authorizeAgent(user, 'bruno')).resolves.toMatchObject({ allowed: false, status: 403 });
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
  it('conta nova testa o plano CRM, com poucos usos das IAs', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    const summary = await getAccessSummary(newUser);
    expect(summary).toMatchObject({ plan: 'crm', planStatus: 'trial', features: ['operations', 'crm', 'pixel'] });
    expect(Date.parse(summary.trialEndsAt!) - Date.parse(newUser.createdAt)).toBe(14 * 86_400_000);
    const no = (id: string) => summary.agents.find((agent) => agent.id === id);
    expect(no('leo')).toMatchObject({ available: true, limit: 15 });
    expect(no('nina')).toMatchObject({ available: true, limit: 5 });
    expect(no('lia')).toMatchObject({ available: true, limit: 5 });
    expect(no('bruno')?.available).toBe(false);
  });

  it('depois do teste, sem plano, nada fica liberado', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    const summary = await getAccessSummary(user);
    expect(summary).toMatchObject({ plan: null, planStatus: 'none', features: [] });
    expect(summary.agents.filter((agent) => agent.available).map((agent) => agent.id)).toEqual(['delivery_diagnostic']);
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

  it('o Pixel da Meta vem no CRM e é adicional pago à parte no Essencial', async () => {
    const { writeCollection, getAccessSummary, businessFeatures } = await services();
    await writeCollection('businesses', [{ id: 'loja-1', userId: user.id, name: 'Loja' }]);
    await writeCollection('users', [user]);
    await writeCollection('subscriptions', [subscription('essential')]);
    expect((await getAccessSummary(user)).features).toEqual(['operations']);
    expect(await businessFeatures('loja-1')).toEqual(['operations']);
    await writeCollection('subscriptions', [
      subscription('essential'),
      { ...subscription('meta_pixel', 'active', '2099-01-01T00:00:00.000Z'), id: 'px' }
    ]);
    expect(await getAccessSummary(user)).toMatchObject({
      features: ['operations', 'pixel'],
      currentPlans: ['essential', 'meta_pixel'],
      pixelAddon: { active: true, endsAt: '2099-01-01T00:00:00.000Z' }
    });
    expect(await businessFeatures('loja-1')).toEqual(['operations', 'pixel']);
    // Pixel vencido: sai do Essencial, mas a tela sabe que a loja já teve (a caixa vem marcada).
    await writeCollection('subscriptions', [
      subscription('essential'),
      { ...subscription('meta_pixel', 'active', '2026-01-01T00:00:00.000Z'), id: 'px' }
    ]);
    expect(await getAccessSummary(user)).toMatchObject({ features: ['operations'], pixelAddon: { active: false } });
  });

  it('o administrador tem tudo', async () => {
    const { writeCollection, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    expect(await getAccessSummary({ ...user, role: 'admin' })).toMatchObject({
      plan: 'crm_ai',
      features: ['operations', 'crm', 'ai', 'pixel']
    });
  });

  it('sem COBRAR_PLANOS a operação e o CRM ficam liberados', async () => {
    delete process.env.COBRAR_PLANOS;
    const { writeCollection, getAccessSummary, businessFeatures } = await services();
    await writeCollection('subscriptions', []);
    expect(await getAccessSummary(user)).toMatchObject({ enforced: false, features: ['operations', 'crm', 'pixel'] });
    expect(await businessFeatures('qualquer')).toEqual(['operations', 'crm', 'ai', 'pixel']);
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
