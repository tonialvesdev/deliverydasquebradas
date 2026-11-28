import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { User } from '../../src/types';

let directory = '';
const user = (id: string, email: string, createdAt: string, extra: Partial<User> = {}): User => ({
  id,
  name: id,
  email,
  businessId: `loja-${id}`,
  createdAt,
  password: 'x',
  ...extra
});
const roles = async () => {
  const { readCollection } = await import('../database/repository');
  return Object.fromEntries((await readCollection<User>('users')).map((item) => [item.id, item.role ?? '-']));
};

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'maispedido-admins-'));
  process.env.MAISPEDIDO_DATA_DIR = directory;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  (await import('../database/repository')).closeDatabases();
  delete process.env.MAISPEDIDO_DATA_DIR;
  delete process.env.ADMIN_EMAILS;
  vi.restoreAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

describe('administradores (ADMIN_EMAILS)', () => {
  it('só promove a conta de dono que já existia quando o e-mail entrou na lista', async () => {
    const { writeCollection } = await import('../database/repository');
    const { ensureAdmins } = await import('./admins');
    await writeCollection('users', [
      user('dono', 'eu@empresa.com', '2026-01-01T00:00:00.000Z'),
      // Funcionário convidado por uma loja qualquer com o e-mail do administrador.
      user('convite', 'socio@empresa.com', '2026-01-01T00:00:00.000Z', { teamRole: 'manager' })
    ]);
    process.env.ADMIN_EMAILS = 'eu@empresa.com, socio@empresa.com, novo@empresa.com';
    await ensureAdmins(new Date('2026-02-01T00:00:00.000Z'));
    expect(await roles()).toEqual({ dono: 'admin', convite: '-' });

    // Alguém se cadastra depois com um e-mail da lista que ainda não tinha conta: não vira administrador.
    await writeCollection('users', [
      ...(await (await import('../database/repository')).readCollection<User>('users')),
      user('intruso', 'novo@empresa.com', '2026-02-02T00:00:00.000Z')
    ]);
    await ensureAdmins(new Date('2026-03-01T00:00:00.000Z'));
    expect((await roles()).intruso).toBe('-');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('novo@empresa.com'));
  });

  it('promovido no painel continua administrador ao reiniciar; ao sair, volta a ser cliente do tráfego', async () => {
    const { writeCollection, readCollection } = await import('../database/repository');
    const { ensureAdmins, promoteAdmin, demoteAdmin } = await import('./admins');
    const principal = user('dono', 'eu@empresa.com', '2026-01-01T00:00:00.000Z', { role: 'admin' });
    await writeCollection('users', [
      principal,
      user('socio', 'socio@empresa.com', '2026-01-01T00:00:00.000Z', { role: 'traffic_client' }),
      user('caixa', 'caixa@loja.com', '2026-01-01T00:00:00.000Z', { teamRole: 'attendant' })
    ]);
    await writeCollection('subscriptions', [
      {
        id: 's1',
        userId: 'socio',
        planId: 'traffic_management',
        status: 'active',
        currentPeriodEndsAt: '2099-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ]);
    process.env.ADMIN_EMAILS = 'eu@empresa.com';
    await ensureAdmins(new Date('2026-02-01T00:00:00.000Z'));
    await promoteAdmin(principal, 'socio', new Date('2026-02-02T00:00:00.000Z'));
    // Funcionário de loja nunca vira administrador do sistema.
    await expect(promoteAdmin(principal, 'caixa')).rejects.toThrow('Funcionário de uma loja');
    await ensureAdmins(new Date('2026-03-01T00:00:00.000Z'));
    expect(await roles()).toEqual({ dono: 'admin', socio: 'admin', caixa: '-' });
    await demoteAdmin(principal, 'socio');
    expect(await roles()).toEqual({ dono: 'admin', socio: 'traffic_client', caixa: '-' });
    const socio = (await readCollection<User>('users')).find((item) => item.id === 'socio')!;
    expect(socio.adminGrantedBy).toBeUndefined();
    // Quem não é administrador não promove ninguém.
    await expect(promoteAdmin(socio, 'caixa')).rejects.toThrow('Só um administrador');
  });

  it('quem sai da lista perde o papel; voltar para a lista conta a partir de agora', async () => {
    const { writeCollection } = await import('../database/repository');
    const { ensureAdmins } = await import('./admins');
    await writeCollection('users', [user('dono', 'eu@empresa.com', '2026-01-01T00:00:00.000Z', { role: 'admin' })]);
    process.env.ADMIN_EMAILS = '';
    await ensureAdmins(new Date('2026-02-01T00:00:00.000Z'));
    expect(await roles()).toEqual({ dono: '-' });
    process.env.ADMIN_EMAILS = 'eu@empresa.com';
    await ensureAdmins(new Date('2026-03-01T00:00:00.000Z'));
    expect(await roles()).toEqual({ dono: 'admin' });
  });
});
