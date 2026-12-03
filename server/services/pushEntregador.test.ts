import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pasta: string;
let fechar: (() => void) | undefined;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-push-'));
  vi.stubEnv('DELIVERYDQ_DATA_DIR', pasta);
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return import('./pushEntregador');
}
const oferta = { pedido: 'p1', loja: 'Burguer do Zé', repasseCentavos: 750, segundos: 20 };

describe('notificação da oferta (Firebase)', () => {
  it('sem a conta de serviço não envia nada', async () => {
    vi.stubEnv('FCM_CONTA_SERVICO', '');
    const busca = vi.fn();
    vi.stubGlobal('fetch', busca);
    const push = await carregar();
    await push.guardarTokenPush('e1', 'token-do-celular');
    expect(push.pushLigado()).toBe(false);
    expect(await push.avisarOfertaPorPush('e1', oferta)).toBe(false);
    expect(busca).not.toHaveBeenCalled();
  });

  it('com a conta de serviço: pega o acesso do Google e manda a oferta com prioridade alta', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const conta = {
      project_id: 'ddq-teste',
      client_email: 'push@ddq-teste.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    };
    vi.stubEnv('FCM_CONTA_SERVICO', Buffer.from(JSON.stringify(conta)).toString('base64'));
    const busca = vi.fn(async (url: string) =>
      url.includes('oauth2')
        ? new Response(JSON.stringify({ access_token: 'acesso', expires_in: 3600 }))
        : new Response(JSON.stringify({ name: 'ok' }))
    );
    vi.stubGlobal('fetch', busca);
    const push = await carregar();
    // Sem o celular registrado, não há para quem mandar.
    expect(await push.avisarOfertaPorPush('e1', oferta)).toBe(false);
    await push.guardarTokenPush('e1', 'token-do-celular');
    expect(await push.avisarOfertaPorPush('e1', oferta)).toBe(true);
    expect(await push.avisarOfertaPorPush('e1', oferta)).toBe(true);
    // O acesso do Google é reaproveitado.
    expect(busca.mock.calls.filter(([url]) => String(url).includes('oauth2'))).toHaveLength(1);
    const [url, opcoes] = busca.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/ddq-teste/messages:send');
    const corpo = JSON.parse(String(opcoes.body));
    expect(corpo.message).toMatchObject({
      token: 'token-do-celular',
      data: { tipo: 'oferta', pedido: 'p1', segundos: '20' },
      android: { priority: 'HIGH', ttl: '20s' }
    });
    // Só dados: quem monta o aviso (com o som repetindo) é o app.
    expect(corpo.message).not.toHaveProperty('notification');
    // O valor vem formatado em reais (com o espaço fixo do formato brasileiro).
    expect(corpo.message.data.titulo).toMatch(/^Nova entrega: R\$\s7,50$/);
  });

  it('celular desinstalou o app: o endereço é esquecido', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    vi.stubEnv(
      'FCM_CONTA_SERVICO',
      JSON.stringify({
        project_id: 'ddq-teste',
        client_email: 'push@ddq-teste.iam.gserviceaccount.com',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
      })
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('oauth2')
          ? new Response(JSON.stringify({ access_token: 'acesso', expires_in: 3600 }))
          : new Response('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 })
      )
    );
    const push = await carregar();
    await push.guardarTokenPush('e1', 'token-velho');
    expect(await push.avisarOfertaPorPush('e1', oferta)).toBe(false);
    const { findOne } = await import('../database/repository');
    expect(await findOne(push.COLECAO_PUSH, 'e1')).toBeUndefined();
  });
});
