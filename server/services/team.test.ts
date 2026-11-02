import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Business, Subscription, User } from '../../src/types';
import { can, ROLE_PERMISSIONS } from '../../src/config/equipe';

let directory = '';
const dono: User = {
  id: 'dono',
  name: 'Dono',
  email: 'dono@x.com',
  businessId: 'loja',
  createdAt: '2026-01-01T00:00:00.000Z',
  password: 'x'
};
const atendente: User = {
  id: 'func',
  name: 'Ana',
  email: 'ana@x.com',
  businessId: 'loja',
  createdAt: new Date().toISOString(),
  teamRole: 'attendant'
};
const cozinha: User = { ...atendente, id: 'coz', email: 'coz@x.com', teamRole: 'kitchen' };
const loja = { id: 'loja', userId: 'dono' } as Business;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'maispedido-equipe-'));
  process.env.MAISPEDIDO_DATA_DIR = directory;
  process.env.COBRAR_PLANOS = '1';
});
afterEach(async () => {
  (await import('../database/repository')).closeDatabases();
  delete process.env.MAISPEDIDO_DATA_DIR;
  delete process.env.COBRAR_PLANOS;
  rmSync(directory, { recursive: true, force: true });
});

describe('papéis da equipe', () => {
  it('quem criou a loja é o dono; o resto usa o papel cadastrado', async () => {
    const { teamRoleOf } = await import('./team');
    expect(teamRoleOf(dono, loja)).toBe('owner');
    expect(teamRoleOf(atendente, loja)).toBe('attendant');
    expect(teamRoleOf({ id: 'outro' }, loja)).toBe('owner'); // conta antiga sem papel continua dona da própria loja
  });

  it('permissões de cada papel', () => {
    expect(can(ROLE_PERMISSIONS.attendant, 'orders')).toBe(true);
    expect(can(ROLE_PERMISSIONS.attendant, 'reports')).toBe(false);
    expect(can(ROLE_PERMISSIONS.kitchen, 'orders')).toBe(false);
    expect(can(ROLE_PERMISSIONS.kitchen, 'orders', 'kitchen')).toBe(true);
    expect(can(ROLE_PERMISSIONS.manager, 'team')).toBe(false);
    expect(can(ROLE_PERMISSIONS.owner, 'team')).toBe(true);
  });

  it('funcionário usa o plano do dono, não um teste grátis próprio', async () => {
    const repository = await import('../database/repository');
    const { getAccessSummary } = await import('./access');
    await repository.writeCollection<User>('users', [dono, atendente, cozinha]);
    await repository.writeCollection<Business>('businesses', [loja]);
    const agora = new Date().toISOString();
    await repository.writeCollection<Subscription>('subscriptions', [
      {
        id: 's',
        userId: 'dono',
        planId: 'essential',
        status: 'active',
        currentPeriodEndsAt: '2099-01-01T00:00:00.000Z',
        createdAt: agora,
        updatedAt: agora
      }
    ]);
    const resumo = await getAccessSummary(atendente);
    expect(resumo).toMatchObject({
      plan: 'essential',
      planStatus: 'active',
      teamRole: 'attendant',
      permissions: ROLE_PERMISSIONS.attendant
    });
    // Sem a assinatura do dono, o funcionário (conta nova) também fica sem plano: não herda teste grátis.
    await repository.writeCollection<Subscription>('subscriptions', []);
    expect(await getAccessSummary(cozinha)).toMatchObject({
      plan: null,
      teamRole: 'kitchen',
      permissions: ['kitchen']
    });
    expect(await getAccessSummary(dono)).toMatchObject({ teamRole: 'owner' });
  });
});
