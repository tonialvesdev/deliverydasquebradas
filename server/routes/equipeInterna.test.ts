import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { User } from '../../src/types';

/** Equipe interna: o administrador cadastra funcionários e cada função só vê a sua área do painel. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const { createApp } = await import('../app');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, sessao?: string) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: (await resposta.json().catch(() => null)) as Record<string, any> };
  };
  const cadastro = await chamar('POST', '/api/auth/register', {
    name: 'Dono',
    email: 'dono@maispedido.test',
    password: 'senha-do-dono-123',
    businessName: 'MaisPedidos'
  });
  await repositorio.mutateCollection<User, undefined>('users', (users) => ({
    items: users.map((user) => (user.id === cadastro.corpo.user.id ? { ...user, role: 'admin' as const } : user)),
    result: undefined
  }));
  const admin = cadastro.corpo.token as string;
  /** Cadastra um funcionário e devolve a sessão dele (login com a senha provisória). */
  const funcionario = async (role: string, email: string) => {
    const criado = await chamar('POST', '/api/admin/staff', { name: 'Fulano Teste', email, role }, admin);
    expect(criado.status).toBe(201);
    const login = await chamar('POST', '/api/auth/login', { email, password: criado.corpo.password });
    expect(login.status).toBe(200);
    expect(login.corpo.user.staffRole).toBe(role);
    return { token: login.corpo.token as string, id: criado.corpo.staff.id as string };
  };
  return { chamar, admin, funcionario, repositorio };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-equipe-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.MAISPEDIDO_SESSION_SECRET_FILE = join(pasta, 'segredo');
  delete process.env.CADASTRO_ABERTO;
  delete process.env.DATABASE_URL;
});

afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('equipe interna', () => {
  it('cada função só abre a sua área', async () => {
    const { chamar, funcionario } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@maispedido.test');
    const front = await funcionario('frontend', 'front@maispedido.test');
    const back = await funcionario('backend', 'back@maispedido.test');

    expect((await chamar('GET', '/api/admin/me', undefined, atendente.token)).corpo.areas).toEqual(['stores']);
    expect((await chamar('GET', '/api/admin/me', undefined, front.token)).corpo.areas).toEqual(['errors-front']);
    expect((await chamar('GET', '/api/admin/me', undefined, back.token)).corpo.areas).toEqual([
      'errors-back',
      'database'
    ]);

    // Banco: só o backend (e o administrador).
    expect((await chamar('GET', '/api/admin/database', undefined, back.token)).status).toBe(200);
    expect((await chamar('GET', '/api/admin/database', undefined, front.token)).status).toBe(403);
    expect((await chamar('GET', '/api/admin/database', undefined, atendente.token)).status).toBe(403);
    // Erros: frontend e backend sim, atendente não.
    expect((await chamar('GET', '/api/errors', undefined, front.token)).status).toBe(200);
    expect((await chamar('GET', '/api/errors', undefined, atendente.token)).status).toBe(403);
    // Cadastrar funcionário: ninguém além do administrador.
    for (const pessoa of [atendente, front, back])
      expect(
        (await chamar('POST', '/api/admin/staff', { name: 'X', email: 'x@x.com', role: 'backend' }, pessoa.token))
          .status
      ).toBe(403);
    // Planos: só o administrador.
    expect(
      (
        await chamar(
          'PUT',
          '/api/access/admin/users/qualquer/subscriptions/essential',
          { status: 'active' },
          back.token
        )
      ).status
    ).toBe(403);
  });

  it('atendente cadastra lojas e só vê e reenvia o acesso das que cadastrou', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@maispedido.test');
    const loja = await chamar(
      'POST',
      '/api/access/admin/users',
      { name: 'Ana', email: 'ana@loja.com', businessName: 'Pizzaria Bella' },
      atendente.token
    );
    expect(loja.status).toBe(201);
    // Loja cadastrada pelo administrador: o atendente não vê nem gera link.
    const outra = await chamar(
      'POST',
      '/api/access/admin/users',
      { name: 'Bia', email: 'bia@loja.com', businessName: 'Burger' },
      admin
    );
    const lista = await chamar('GET', '/api/access/admin/users', undefined, atendente.token);
    expect(lista.corpo.users.map((user: User) => user.email)).toEqual(['ana@loja.com']);
    expect(lista.corpo.users[0].subscriptions).toEqual([]);
    expect(
      (await chamar('POST', `/api/access/admin/users/${loja.corpo.user.id}/password-link`, {}, atendente.token)).status
    ).toBe(200);
    expect(
      (await chamar('POST', `/api/access/admin/users/${outra.corpo.user.id}/password-link`, {}, atendente.token)).status
    ).toBe(403);
    // O administrador vê as lojas, mas não os funcionários na lista de clientes.
    const todos = await chamar('GET', '/api/access/admin/users', undefined, admin);
    expect(todos.corpo.users.map((user: User) => user.email)).not.toContain('atendente@maispedido.test');
  });

  it('banco: só leitura, segredos ocultos, dados pessoais mascarados e consulta registrada', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const back = await funcionario('backend', 'back@maispedido.test');
    const colecoes = await chamar('GET', '/api/admin/database', undefined, back.token);
    const users = colecoes.corpo.collections.find((item: { name: string }) => item.name === 'users');
    expect(users.records).toBeGreaterThan(0);
    const pagina = await chamar('GET', '/api/admin/database/users?page=1&q=', undefined, back.token);
    const texto = JSON.stringify(pagina.corpo.records);
    expect(texto).not.toMatch(/scrypt|\$2[aby]\$|senha-do-dono/);
    expect(texto).toContain('do****@maispedido.test');
    expect(texto).not.toContain('dono@maispedido.test');
    // Buscar pelo e-mail completo não acha nada: a busca roda sobre o texto mascarado.
    const busca = await chamar('GET', '/api/admin/database/users?page=1&q=dono%40maispedido', undefined, back.token);
    expect(busca.corpo.total).toBe(0);
    // Nada de escrita pelo banco.
    expect((await chamar('PUT', '/api/admin/database/users', { x: 1 }, back.token)).status).toBe(404);
    // Coleção de sessões ou senhas: só a contagem.
    expect((await chamar('GET', '/api/admin/database/password-resets', undefined, back.token)).status).toBe(403);
    const registro = await chamar('GET', '/api/admin/audit', undefined, admin);
    expect(registro.corpo.entries.some((item: { action: string }) => item.action === 'consulta ao banco')).toBe(true);
  });

  it('funcionário removido perde o acesso na hora', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const front = await funcionario('frontend', 'front@maispedido.test');
    expect((await chamar('DELETE', `/api/admin/staff/${front.id}`, undefined, admin)).status).toBe(200);
    expect((await chamar('GET', '/api/admin/me', undefined, front.token)).status).toBe(401);
  });
});
