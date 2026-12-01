import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;

type Chamada = { method: string; url: string; body?: { messaging_product?: string; pin?: string } };
const entrada = { businessId: 'b', code: 'codigo', phoneNumberId: '111', businessAccountId: '222' };

function simularMeta({
  telefone = {},
  registro = { status: 200, body: { success: true } as unknown }
}: { telefone?: Record<string, unknown>; registro?: { status: number; body: unknown } } = {}) {
  const chamadas: Chamada[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const endereco = String(url);
      chamadas.push({
        method: init.method ?? 'GET',
        url: endereco,
        body: init.body ? JSON.parse(String(init.body)) : undefined
      });
      const responder = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (endereco.includes('/oauth/access_token')) return responder(200, { access_token: 'token-da-loja' });
      if (endereco.endsWith('/222/subscribed_apps')) return responder(200, { success: true });
      if (endereco.endsWith('/111/register')) return responder(registro.status, registro.body);
      return responder(200, {
        id: '111',
        display_phone_number: '+55 21 3333-4444',
        verified_name: 'Loja',
        ...telefone
      });
    })
  );
  return chamadas;
}

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const whatsapp = await import('./whatsapp');
  const conexoes = () => repositorio.readCollection<Record<string, string>>('whatsapp-connections');
  return { whatsapp, conexoes };
}

const registroDe = (chamadas: Chamada[]) => chamadas.find((chamada) => chamada.url.endsWith('/111/register'));

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-whatsapp-'));
  Object.assign(process.env, {
    DELIVERYDQ_DATA_DIR: pasta,
    META_APP_ID: 'app',
    META_APP_SECRET: 'segredo',
    WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: 'config',
    WHATSAPP_VERIFY_TOKEN: 'verificar',
    WHATSAPP_GRAPH_VERSION: 'v27.0',
    WHATSAPP_TOKEN_ENCRYPTION_KEY: 'chave-de-teste-com-mais-de-32-caracteres!'
  });
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('conexão do número com a Meta', () => {
  it('número novo: assina os avisos e registra com um PIN de 6 dígitos, nessa ordem', async () => {
    const { whatsapp, conexoes } = await iniciar();
    const chamadas = simularMeta();
    await whatsapp.completeEmbeddedSignup(entrada);
    const registro = registroDe(chamadas);
    expect(registro?.method).toBe('POST');
    expect(registro?.body?.messaging_product).toBe('whatsapp');
    expect(registro?.body?.pin).toMatch(/^\d{6}$/);
    const ordem = chamadas.map((chamada) => chamada.url);
    expect(ordem.findIndex((url) => url.endsWith('subscribed_apps'))).toBeLessThan(
      ordem.findIndex((url) => url.endsWith('/register'))
    );
    expect(await conexoes()).toHaveLength(1);
  });

  it('o PIN fica guardado criptografado, e o token também', async () => {
    const { whatsapp, conexoes } = await iniciar();
    const chamadas = simularMeta();
    await whatsapp.completeEmbeddedSignup(entrada);
    const pin = registroDe(chamadas)!.body!.pin!;
    const [conexao] = await conexoes();
    expect(conexao.encryptedPin).toBeTruthy();
    expect(JSON.stringify(conexao)).not.toContain(`"${pin}"`);
    expect(JSON.stringify(conexao)).not.toContain('token-da-loja');
  });

  it('cada conexão usa um PIN diferente', async () => {
    const { whatsapp } = await iniciar();
    const pins = new Set<string>();
    for (const businessId of ['a', 'b', 'c', 'd']) {
      const chamadas = simularMeta();
      await whatsapp.completeEmbeddedSignup({ ...entrada, businessId });
      pins.add(registroDe(chamadas)!.body!.pin!);
    }
    expect(pins.size).toBeGreaterThan(1);
  });

  it('número que também usa o app WhatsApp Business (coexistência) não é registrado', async () => {
    const { whatsapp, conexoes } = await iniciar();
    const chamadas = simularMeta({ telefone: { is_on_biz_app: true, platform_type: 'CLOUD_API' } });
    await whatsapp.completeEmbeddedSignup(entrada);
    expect(registroDe(chamadas)).toBeUndefined();
    expect(await conexoes()).toHaveLength(1);
  });

  it('número já registrado na Cloud API (reconexão) não é registrado de novo', async () => {
    const { whatsapp } = await iniciar();
    const chamadas = simularMeta({ telefone: { platform_type: 'CLOUD_API' } });
    await whatsapp.completeEmbeddedSignup(entrada);
    expect(registroDe(chamadas)).toBeUndefined();
  });

  it('o registro falhou: a conexão não é salva, porque o número não conseguiria enviar', async () => {
    const { whatsapp, conexoes } = await iniciar();
    simularMeta({ registro: { status: 400, body: { error: { message: 'Falhou', code: 100 } } } });
    await expect(whatsapp.completeEmbeddedSignup(entrada)).rejects.toThrow('Falhou');
    expect(await conexoes()).toHaveLength(0);
  });

  it('número com verificação em duas etapas: explica o que fazer', async () => {
    const { whatsapp, conexoes } = await iniciar();
    simularMeta({ registro: { status: 400, body: { error: { message: 'PIN mismatch', code: 133005 } } } });
    await expect(whatsapp.completeEmbeddedSignup(entrada)).rejects.toThrow('verificação em duas etapas');
    expect(await conexoes()).toHaveLength(0);
  });
});
