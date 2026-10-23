import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Subscription, User } from '../../src/types';

let directory = '';
const user: User = { id: 'user-1', name: 'Cliente', email: 'cliente@teste.com', businessId: 'business-1', createdAt: '2026-01-01T00:00:00.000Z' };

async function services() {
  const repository = await import('../database/repository');
  const access = await import('./access');
  return { ...repository, ...access };
}

beforeEach(() => { directory = mkdtempSync(path.join(tmpdir(), 'maispedido-access-')); process.env.MAISPEDIDO_DATA_DIR = directory; });
afterEach(async () => {
  // No Windows o arquivo do banco não pode ser apagado enquanto estiver aberto.
  (await import('../database/repository')).closeDatabases();
  delete process.env.MAISPEDIDO_DATA_DIR;
  rmSync(directory, { recursive: true, force: true });
});

function subscription(planId: Subscription['planId'], status: Subscription['status'] = 'active'): Subscription {
  const now = new Date().toISOString();
  return { id: `${planId}-1`, userId: user.id, planId, status, createdAt: now, updatedAt: now, currentPeriodEndsAt: '2099-01-01T00:00:00.000Z' };
}

describe('plan access', () => {
  it('grants only the free agents to a free user', async () => {
    const { writeCollection, authorizeAgent, getAccessSummary } = await services();
    await writeCollection('subscriptions', []);
    const summary = await getAccessSummary(user);
    expect(summary.agents.find((agent) => agent.id === 'bia')).toMatchObject({ available: true, access: 'free' });
    expect(summary.agents.find((agent) => agent.id === 'leo')).toMatchObject({ available: true, access: 'free' });
    expect(summary.agents.find((agent) => agent.id === 'nina')).toMatchObject({ available: false });
    await expect(authorizeAgent(user, 'delivery_diagnostic')).resolves.toMatchObject({ allowed: true });
    await expect(authorizeAgent(user, 'nina')).resolves.toMatchObject({ allowed: false, status: 403 });
  });

  it('grants the traffic client basic agents only', async () => {
    const { writeCollection, getAccessSummary, authorizeAgent } = await services();
    await writeCollection('subscriptions', [subscription('traffic_management')]);
    const summary = await getAccessSummary(user);
    expect(summary.agents.find((agent) => agent.id === 'leo')).toMatchObject({ available: true, access: 'basic' });
    await expect(authorizeAgent(user, 'nina')).resolves.toMatchObject({ allowed: false, status: 403 });
  });

  it('grants CRM AI access and enforces its configured limit', async () => {
    const { writeCollection, authorizeAgent, consumeAgentUsage } = await services();
    await writeCollection('subscriptions', [{ ...subscription('crm_ai'), limits: { delivery_diagnostic: 1 } }]);
    await expect(authorizeAgent(user, 'max')).resolves.toMatchObject({ allowed: true });
    await expect(authorizeAgent(user, 'bruno')).resolves.toMatchObject({ allowed: true });
    await consumeAgentUsage(user.id, 'delivery_diagnostic');
    await expect(authorizeAgent(user, 'delivery_diagnostic')).resolves.toMatchObject({ allowed: false, status: 429 });
  });
});
