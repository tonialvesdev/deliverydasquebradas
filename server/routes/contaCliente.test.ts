import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  return async (metodo: string, caminho: string, corpo?: unknown, token?: string) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { 'x-cliente-token': token } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: await resposta.json(), cabecalhos: resposta.headers };
  };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-cliente-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  delete process.env.GOOGLE_CLIENT_ID;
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

const CADASTRO = { nome: 'Bia Souza', email: 'Bia@Exemplo.com', celular: '(11) 91234-5678', senha: 'senha-boa-123' };

describe('conta do cliente do app', () => {
  it('cria a conta com celular obrigatório, entra, muda os dados e exclui', async () => {
    const chamar = await iniciar();

    const semCelular = await chamar('POST', '/api/cliente/cadastro', { ...CADASTRO, celular: '1234' });
    expect(semCelular.status).toBe(400);
    expect(semCelular.corpo.message).toMatch(/celular/i);

    const criado = await chamar('POST', '/api/cliente/cadastro', CADASTRO);
    expect(criado.status).toBe(201);
    expect(criado.corpo.cliente).toMatchObject({ email: 'bia@exemplo.com', celular: '11912345678', temSenha: true });
    expect(criado.corpo.cliente.senha).toBeUndefined();

    const repetido = await chamar('POST', '/api/cliente/cadastro', { ...CADASTRO, email: 'outra@exemplo.com' });
    expect(repetido.status).toBe(409);

    expect(
      (await chamar('POST', '/api/cliente/entrar', { email: 'bia@exemplo.com', senha: 'errada-123' })).status
    ).toBe(401);
    const entrou = await chamar('POST', '/api/cliente/entrar', { email: 'BIA@exemplo.com', senha: 'senha-boa-123' });
    expect(entrou.status).toBe(200);
    const token = entrou.corpo.token as string;

    expect((await chamar('GET', '/api/cliente/eu')).status).toBe(401);
    expect((await chamar('GET', '/api/cliente/eu', undefined, `${token}x`)).status).toBe(401);
    expect((await chamar('GET', '/api/cliente/eu', undefined, token)).corpo.cliente.nome).toBe('Bia Souza');

    const mudou = await chamar('PUT', '/api/cliente/eu', { nome: 'Bia S.', celular: '11 98765-4321' }, token);
    expect(mudou.corpo.cliente).toMatchObject({ nome: 'Bia S.', celular: '11987654321' });

    expect((await chamar('DELETE', '/api/cliente/eu', undefined, token)).status).toBe(200);
    expect((await chamar('GET', '/api/cliente/eu', undefined, token)).status).toBe(401);
  });

  it('Google desligado no servidor: a tela não mostra o botão e o login recusa', async () => {
    const chamar = await iniciar();
    expect((await chamar('GET', '/api/cliente/opcoes')).corpo.googleClientId).toBeNull();
    expect((await chamar('POST', '/api/cliente/google', { credential: 'a.b.c' })).status).toBe(401);
  });

  it('esqueci a senha: sem e-mail ligado avisa; com e-mail, o link troca a senha uma vez só', async () => {
    let chamar = await iniciar();
    expect((await chamar('POST', '/api/cliente/senha/esqueci', { email: 'bia@exemplo.com' })).status).toBe(503);

    await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
    fechar?.();
    process.env.RESEND_API_KEY = 'chave-de-teste';
    process.env.EMAIL_FROM = 'DDQ <teste@ddq.test>';
    const enviados: string[] = [];
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('api.resend.com')) {
        enviados.push(String(init?.body));
        return new Response('{}', { status: 200 });
      }
      return fetchOriginal(url, init);
    }) as typeof fetch;
    try {
      chamar = await iniciar();
      await chamar('POST', '/api/cliente/cadastro', CADASTRO);
      const semConta = await chamar('POST', '/api/cliente/senha/esqueci', { email: 'ninguem@exemplo.com' });
      expect(semConta.status).toBe(200);
      expect(enviados).toHaveLength(0);
      expect((await chamar('POST', '/api/cliente/senha/esqueci', { email: 'bia@exemplo.com' })).status).toBe(200);
      expect(enviados).toHaveLength(1);
      const codigo = decodeURIComponent(enviados[0].match(/senha=([\w%-]+)/)![1]);

      const nova = await chamar('POST', '/api/cliente/senha/nova', { codigo, senha: 'senha-nova-456' });
      expect(nova.status).toBe(200);
      expect(nova.corpo.cliente.email).toBe('bia@exemplo.com');
      expect((await chamar('POST', '/api/cliente/senha/nova', { codigo, senha: 'outra-senha-789' })).status).toBe(400);
      expect(
        (await chamar('POST', '/api/cliente/entrar', { email: 'bia@exemplo.com', senha: 'senha-nova-456' })).status
      ).toBe(200);
    } finally {
      globalThis.fetch = fetchOriginal;
    }
  });

  it('a localização fica liberada para o próprio site', async () => {
    const chamar = await iniciar();
    const resposta = await chamar('GET', '/api/cliente/opcoes');
    expect(resposta.cabecalhos.get('permissions-policy')).toContain('geolocation=(self)');
  });
});
