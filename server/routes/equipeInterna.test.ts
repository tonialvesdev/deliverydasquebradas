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
    email: 'dono@deliverydq.test',
    password: 'senha-do-dono-123',
    businessName: 'Delivery das Quebradas'
  });
  await repositorio.mutateCollection<User, undefined>('users', (users) => ({
    items: users.map((user) => (user.id === cadastro.corpo.user.id ? { ...user, role: 'admin' as const } : user)),
    result: undefined
  }));
  const admin = cadastro.corpo.token as string;
  /** Liga a verificação em duas etapas (pelo WhatsApp) da conta, como o painel exige do administrador e do backend. */
  const ligarDuasEtapas = (userId: string) =>
    repositorio.mutateCollection<{ id: string }, true>('two-factor', (items) => ({
      items: [
        ...items.filter((item) => item.id !== userId),
        { id: userId, userId, whatsappPhone: '5521900000000', recoveryCodes: [], updatedAt: new Date().toISOString() }
      ],
      result: true
    }));
  // Sem a verificação, o administrador só vê o pedido para ativá-la.
  const semDuasEtapas = await chamar('GET', '/api/admin/me', undefined, admin);
  expect(semDuasEtapas.corpo.needsTwoFactor).toBe(true);
  expect(semDuasEtapas.corpo.areas).toEqual([]);
  expect((await chamar('GET', '/api/admin/staff', undefined, admin)).corpo.code).toBe('two_factor_required');
  await ligarDuasEtapas(cadastro.corpo.user.id);
  /** Cadastra um funcionário e devolve a sessão dele (login com a senha provisória). */
  const funcionario = async (role: string, email: string) => {
    const criado = await chamar('POST', '/api/admin/staff', { name: 'Fulano Teste', email, role }, admin);
    expect(criado.status).toBe(201);
    const login = await chamar('POST', '/api/auth/login', { email, password: criado.corpo.password });
    expect(login.status).toBe(200);
    expect(login.corpo.user.staffRole).toBe(role);
    // Dev backend vê o banco: também precisa da verificação em duas etapas.
    if (role === 'backend') {
      expect((await chamar('GET', '/api/admin/database', undefined, login.corpo.token)).status).toBe(403);
      await ligarDuasEtapas(criado.corpo.staff.id);
    }
    return { token: login.corpo.token as string, id: criado.corpo.staff.id as string };
  };
  return { chamar, admin, funcionario, repositorio, ligarDuasEtapas, adminId: cadastro.corpo.user.id as string };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-equipe-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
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
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
    const front = await funcionario('frontend', 'front@deliverydq.test');
    const back = await funcionario('backend', 'back@deliverydq.test');

    expect((await chamar('GET', '/api/admin/me', undefined, atendente.token)).corpo.areas).toEqual([
      'stores',
      'support',
      'couriers'
    ]);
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

  it('administrador torna outra pessoa administradora com um clique; nenhuma outra função faz isso', async () => {
    const { chamar, admin, adminId, funcionario, repositorio, ligarDuasEtapas } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
    const back = await funcionario('backend', 'back@deliverydq.test');
    // Dev backend e atendente não promovem ninguém, nem a si mesmos, e não tiram administrador.
    for (const pessoa of [atendente, back]) {
      expect((await chamar('POST', `/api/admin/staff/${pessoa.id}/admin`, undefined, pessoa.token)).status).toBe(403);
      expect((await chamar('DELETE', `/api/admin/staff/${adminId}/admin`, undefined, pessoa.token)).status).toBe(403);
    }
    expect((await chamar('POST', `/api/admin/staff/${atendente.id}/admin`, undefined, back.token)).status).toBe(403);

    // O administrador promove o atendente com um clique.
    const promovido = await chamar('POST', `/api/admin/staff/${atendente.id}/admin`, undefined, admin);
    expect(promovido.status).toBe(200);
    expect(promovido.corpo.staff).toMatchObject({
      role: 'admin',
      adminSource: 'panel',
      staffRole: 'attendant',
      adminGrantedBy: 'dono@deliverydq.test'
    });
    expect((await chamar('POST', `/api/admin/staff/${atendente.id}/admin`, undefined, admin)).status).toBe(409);
    // Como todo administrador, só abre o painel depois de ativar a verificação em duas etapas.
    expect((await chamar('GET', '/api/admin/me', undefined, atendente.token)).corpo).toMatchObject({
      role: 'admin',
      needsTwoFactor: true,
      areas: []
    });

    // O servidor reinicia: quem foi promovido no painel continua administrador (não depende de ADMIN_EMAILS).
    process.env.ADMIN_EMAILS = 'dono@deliverydq.test';
    await (await import('../services/admins')).ensureAdmins();
    const papel = async (email: string) =>
      (await repositorio.readCollection<User>('users')).find((item) => item.email === email)?.role;
    expect(await papel('atendente@deliverydq.test')).toBe('admin');
    expect(await papel('dono@deliverydq.test')).toBe('admin');
    const equipe = (await chamar('GET', '/api/admin/staff', undefined, admin)).corpo.staff as Record<string, string>[];
    expect(equipe.find((item) => item.id === adminId)?.adminSource).toBe('server');

    // Ninguém tira o próprio acesso, e o administrador principal não sai pelo painel.
    expect((await chamar('DELETE', `/api/admin/staff/${adminId}/admin`, undefined, admin)).status).toBe(400);
    await ligarDuasEtapas(atendente.id);
    expect((await chamar('DELETE', `/api/admin/staff/${adminId}/admin`, undefined, atendente.token)).status).toBe(409);
    // O promovido também não toma a conta do principal: nada de link de senha nem de desligar a verificação dele.
    expect((await chamar('POST', `/api/access/admin/users/${adminId}/password-link`, {}, atendente.token)).status).toBe(
      403
    );
    expect(
      (await chamar('POST', `/api/access/admin/users/${adminId}/two-factor/disable`, {}, atendente.token)).status
    ).toBe(403);
    // O principal pode ajudar o promovido (ele perdeu o celular, por exemplo).
    expect((await chamar('POST', `/api/access/admin/users/${atendente.id}/password-link`, {}, admin)).status).toBe(200);
    // Desfazer: o administrador tira o papel e a pessoa volta para a área de atendente.
    const tirado = await chamar('DELETE', `/api/admin/staff/${atendente.id}/admin`, undefined, admin);
    expect(tirado.status).toBe(200);
    expect(tirado.corpo.staff).toMatchObject({ role: 'attendant' });
    expect((await chamar('GET', '/api/admin/me', undefined, atendente.token)).corpo.areas).toEqual([
      'stores',
      'support',
      'couriers'
    ]);
    const registro = (await chamar('GET', '/api/admin/audit', undefined, admin)).corpo.entries as {
      action: string;
    }[];
    expect(registro.map((item) => item.action)).toEqual(
      expect.arrayContaining(['tornou administrador', 'tirou o acesso de administrador'])
    );
  });

  it('assinaturas e lucro do mês: o administrador vê e salva os custos fixos, o atendente não', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
    // Uma loja nova, em teste grátis.
    await chamar('POST', '/api/auth/register', {
      name: 'Ana',
      email: 'ana@loja.com',
      password: 'senha-da-ana-123',
      businessName: 'Pizzaria Bella'
    });
    const resumo = await chamar('GET', '/api/access/admin/subscriptions', undefined, admin);
    expect(resumo.status).toBe(200);
    // O administrador e o funcionário da equipe não contam como clientes.
    expect(resumo.corpo.counts).toEqual({ active: 0, manual: 0, trial: 1, inactive: 0 });
    expect(resumo.corpo.accounts[0]).toMatchObject({ email: 'ana@loja.com', businessName: 'Pizzaria Bella' });
    const salvo = await chamar(
      'PUT',
      '/api/access/admin/fixed-costs',
      { items: [{ name: 'Servidor (Hostinger)', monthlyBrl: 89.9 }] },
      admin
    );
    expect(salvo.status).toBe(200);
    const depois = (await chamar('GET', '/api/access/admin/subscriptions', undefined, admin)).corpo;
    expect(depois).toMatchObject({ fixedCostsBrl: 89.9, revenueBrl: 0, profitBrl: -89.9 });
    // Histórico mês a mês: o mês em andamento é o último, calculado na hora.
    expect(depois.history.at(-1)).toMatchObject({ month: depois.month, closed: false, profitBrl: -89.9 });
    expect((await chamar('PUT', '/api/access/admin/fixed-costs', { items: [{ name: '' }] }, admin)).status).toBe(400);
    expect((await chamar('GET', '/api/access/admin/subscriptions', undefined, atendente.token)).status).toBe(403);
    expect((await chamar('PUT', '/api/access/admin/fixed-costs', { items: [] }, atendente.token)).status).toBe(403);

    // Recebimento fora do sistema: entra na receita do mês e some ao apagar; só o administrador lança.
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const recebimento = { description: 'Tráfego', category: 'traffic_management', amountBrl: 750, receivedOn: hoje };
    expect((await chamar('POST', '/api/access/admin/external-income', recebimento, atendente.token)).status).toBe(403);
    const lancado = await chamar('POST', '/api/access/admin/external-income', recebimento, admin);
    expect(lancado.status).toBe(201);
    const comFora = (await chamar('GET', '/api/access/admin/subscriptions', undefined, admin)).corpo;
    expect(comFora).toMatchObject({ revenueBrl: 750, profitBrl: 660.1 });
    expect(comFora.externalIncome).toEqual([expect.objectContaining({ description: 'Tráfego', amountBrl: 750 })]);
    expect(
      (await chamar('DELETE', `/api/access/admin/external-income/${lancado.corpo.item.id}`, undefined, admin)).status
    ).toBe(200);
    expect((await chamar('GET', '/api/access/admin/subscriptions', undefined, admin)).corpo.revenueBrl).toBe(0);
    expect(
      (await chamar('POST', '/api/access/admin/external-income', { ...recebimento, amountBrl: 0 }, admin)).status
    ).toBe(400);
  });

  it('custo de IA por loja: o administrador vê, o atendente não', async () => {
    const { chamar, admin, funcionario, repositorio } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
    const { consumeAgentUsage } = await import('../services/access');
    const eu = (await repositorio.readCollection<User>('users')).find(
      (item) => item.email === 'dono@deliverydq.test'
    )!.id;
    expect(eu).toBeTruthy();
    // US$ 1 em duas conversas do Leo (com o dólar a R$ 5,50: R$ 5,50).
    await consumeAgentUsage(eu, 'leo', 400_000);
    await consumeAgentUsage(eu, 'leo', 600_000);
    process.env.DOLAR_REAL = '5,50';
    const custo = await chamar('GET', '/api/access/admin/ai-costs', undefined, admin);
    expect(custo.status).toBe(200);
    expect(custo.corpo).toMatchObject({ usdBrl: 5.5, totalCostBrl: 5.5 });
    expect(custo.corpo.stores).toEqual([
      expect.objectContaining({
        userId: eu,
        name: 'Delivery das Quebradas',
        totalUses: 2,
        uses: { leo: 2 },
        costBrl: 5.5
      })
    ]);
    // Mês sem uso: lista vazia.
    expect((await chamar('GET', '/api/access/admin/ai-costs?mes=2020-01', undefined, admin)).corpo.stores).toEqual([]);
    expect((await chamar('GET', '/api/access/admin/ai-costs', undefined, atendente.token)).status).toBe(403);
  });

  it('atendente cadastra lojas e só vê e reenvia o acesso das que cadastrou', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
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
    expect(todos.corpo.users.map((user: User) => user.email)).not.toContain('atendente@deliverydq.test');
  });

  it('banco: só leitura, segredos ocultos, dados pessoais mascarados e consulta registrada', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const back = await funcionario('backend', 'back@deliverydq.test');
    const colecoes = await chamar('GET', '/api/admin/database', undefined, back.token);
    const users = colecoes.corpo.collections.find((item: { name: string }) => item.name === 'users');
    expect(users.records).toBeGreaterThan(0);
    const pagina = await chamar('GET', '/api/admin/database/users?page=1&q=', undefined, back.token);
    const texto = JSON.stringify(pagina.corpo.records);
    expect(texto).not.toMatch(/scrypt|\$2[aby]\$|senha-do-dono/);
    expect(texto).toContain('do****@deliverydq.test');
    expect(texto).not.toContain('dono@deliverydq.test');
    // Buscar pelo e-mail completo não acha nada: a busca roda sobre o texto mascarado.
    const busca = await chamar('GET', '/api/admin/database/users?page=1&q=dono%40deliverydq', undefined, back.token);
    expect(busca.corpo.total).toBe(0);
    // Nada de escrita pelo banco.
    expect((await chamar('PUT', '/api/admin/database/users', { x: 1 }, back.token)).status).toBe(404);
    // Coleção de sessões ou senhas: só a contagem.
    expect((await chamar('GET', '/api/admin/database/password-resets', undefined, back.token)).status).toBe(403);
    const registro = await chamar('GET', '/api/admin/audit', undefined, admin);
    expect(registro.corpo.entries.some((item: { action: string }) => item.action === 'consulta ao banco')).toBe(true);
  });

  it('chamados: a loja abre, a equipe responde e outra loja não vê', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const atendente = await funcionario('attendant', 'atendente@deliverydq.test');
    const front = await funcionario('frontend', 'front@deliverydq.test');
    const loja = await chamar('POST', '/api/auth/register', {
      name: 'Ana',
      email: 'ana@loja.com',
      password: 'senha-da-ana-123',
      businessName: 'Pizzaria Bella'
    });
    const outra = await chamar('POST', '/api/auth/register', {
      name: 'Bia',
      email: 'bia@loja.com',
      password: 'senha-da-bia-123',
      businessName: 'Burger'
    });
    const aberto = await chamar(
      'POST',
      '/api/support',
      { category: 'problem', subject: 'Impressora parou', message: 'Não imprime desde ontem.' },
      loja.corpo.token
    );
    expect(aberto.status).toBe(201);
    expect(aberto.corpo.ticket.number).toBe(1);
    expect((await chamar('POST', '/api/support', { subject: 'x', message: '' }, loja.corpo.token)).status).toBe(400);
    // Outra loja não vê nem responde o chamado.
    expect((await chamar('GET', '/api/support', undefined, outra.corpo.token)).corpo.tickets).toEqual([]);
    expect(
      (await chamar('POST', `/api/support/${aberto.corpo.ticket.id}/messages`, { text: 'oi' }, outra.corpo.token))
        .status
    ).toBe(404);
    // Administrador e atendente veem; dev frontend não.
    expect((await chamar('GET', '/api/admin/support', undefined, admin)).corpo.tickets).toHaveLength(1);
    expect((await chamar('GET', '/api/admin/support', undefined, front.token)).status).toBe(403);
    const resposta = await chamar(
      'POST',
      `/api/admin/support/${aberto.corpo.ticket.id}/messages`,
      { text: 'Já estamos vendo, Ana.' },
      atendente.token
    );
    expect(resposta.corpo.ticket.status).toBe('in_progress');
    const daLoja = (await chamar('GET', '/api/support', undefined, loja.corpo.token)).corpo.tickets[0];
    expect(daLoja.unreadByStore).toBe(true);
    expect(daLoja.messages.at(-1).text).toBe('Já estamos vendo, Ana.');
    await chamar('PUT', `/api/admin/support/${aberto.corpo.ticket.id}`, { status: 'resolved' }, admin);
    // A loja responde depois de resolvido: o chamado reabre.
    const reaberto = await chamar(
      'POST',
      `/api/support/${aberto.corpo.ticket.id}/messages`,
      { text: 'Voltou a falhar.' },
      loja.corpo.token
    );
    expect(reaberto.corpo.ticket.status).toBe('open');
  });

  it('funcionário removido perde o acesso na hora', async () => {
    const { chamar, admin, funcionario } = await iniciar();
    const front = await funcionario('frontend', 'front@deliverydq.test');
    expect((await chamar('DELETE', `/api/admin/staff/${front.id}`, undefined, admin)).status).toBe(200);
    expect((await chamar('GET', '/api/admin/me', undefined, front.token)).status).toBe(401);
  });
});
