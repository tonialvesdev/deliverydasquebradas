import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccessSummary } from '../types';
import { evaluateLicense, OFFLINE_LICENSE_HOURS } from '../utils/licencaOffline';

const HORA = 3_600_000;
const agora = Date.parse('2026-11-15T20:00:00Z');
const acesso = (parcial: Partial<AccessSummary> = {}) =>
  ({ enforced: true, isAdmin: false, features: ['operations'], planStatus: 'active', ...parcial }) as AccessSummary;

/** localStorage e eventos mínimos: os testes rodam no Node, sem navegador. */
function fakeWindow() {
  const store = new Map<string, string>();
  const eventos: { type: string; detail?: unknown }[] = [];
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null
    },
    dispatchEvent: (event: CustomEvent) => {
      eventos.push({ type: event.type, detail: event.detail });
      return true;
    }
  });
  return { store, eventos };
}

const ambienteOriginal = { ...process.env };
beforeEach(() => {
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

async function carregar() {
  const servidor = await import('../../server/services/offlineLicense');
  servidor.resetOfflineLicenseKeys();
  const app = await import('./offlineLicense');
  return { servidor, app };
}

describe('licença do uso sem internet', () => {
  it('vale 72 h depois da última conexão, para a mesma conta', async () => {
    fakeWindow();
    const { servidor, app } = await carregar();
    const emitida = servidor.issueOfflineLicense({ userId: 'u1', businessId: 'b1', access: acesso() }, agora);
    expect(emitida.payload.validUntil).toBe(agora + OFFLINE_LICENSE_HOURS * HORA);
    app.storeOfflineLicense({ ...emitida, serverTime: agora });
    expect(await app.offlineVerdict('u1', agora + 71 * HORA)).toMatchObject({ ok: true });
    expect(await app.offlineVerdict('u1', agora + 73 * HORA)).toEqual({ ok: false, reason: 'expired' });
    expect(await app.offlineVerdict('outra', agora)).toEqual({ ok: false, reason: 'other-user' });
  });

  it('nunca passa do fim do plano pago nem do teste grátis', async () => {
    fakeWindow();
    const { servidor } = await carregar();
    const fim = new Date(agora + 5 * HORA).toISOString();
    expect(
      servidor.issueOfflineLicense({ userId: 'u', businessId: 'b', access: acesso({ planEndsAt: fim }) }, agora).payload
        .validUntil
    ).toBe(agora + 5 * HORA);
    expect(
      servidor.issueOfflineLicense(
        { userId: 'u', businessId: 'b', access: acesso({ planStatus: 'trial', trialEndsAt: fim }) },
        agora
      ).payload.validUntil
    ).toBe(agora + 5 * HORA);
    // Instalação sem cobrança (app local): só o limite de horas.
    expect(
      servidor.issueOfflineLicense(
        { userId: 'u', businessId: 'b', access: acesso({ enforced: false, planEndsAt: fim }) },
        agora
      ).payload.validUntil
    ).toBe(agora + OFFLINE_LICENSE_HOURS * HORA);
  });

  it('conta sem o plano em dia recebe licença bloqueada', async () => {
    fakeWindow();
    const { servidor, app } = await carregar();
    const emitida = servidor.issueOfflineLicense(
      { userId: 'u1', businessId: 'b1', access: acesso({ features: [] }) },
      agora
    );
    expect(emitida.payload.status).toBe('blocked');
    app.storeOfflineLicense({ ...emitida, serverTime: agora });
    expect(await app.offlineVerdict('u1', agora)).toEqual({ ok: false, reason: 'blocked' });
  });

  it('licença editada no computador perde a assinatura', async () => {
    const { store } = fakeWindow();
    const { servidor, app } = await carregar();
    const emitida = servidor.issueOfflineLicense({ userId: 'u1', businessId: 'b1', access: acesso() }, agora);
    app.storeOfflineLicense({ ...emitida, serverTime: agora });
    const salvo = JSON.parse(store.get('maispedido_offline_license')!);
    const [dados, assinatura] = salvo.license.split('.');
    const payload = JSON.parse(Buffer.from(dados, 'base64url').toString('utf8'));
    const esticado = Buffer.from(JSON.stringify({ ...payload, validUntil: agora + 999 * HORA })).toString('base64url');
    store.set('maispedido_offline_license', JSON.stringify({ ...salvo, license: `${esticado}.${assinatura}` }));
    expect(await app.offlineVerdict('u1', agora + 100 * HORA)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('relógio voltado para trás não estica o prazo', async () => {
    fakeWindow();
    const { servidor, app } = await carregar();
    app.storeOfflineLicense({
      ...servidor.issueOfflineLicense({ userId: 'u1', businessId: 'b1', access: acesso() }, agora),
      serverTime: agora
    });
    expect(await app.offlineVerdict('u1', agora - 2 * HORA)).toEqual({ ok: false, reason: 'clock' });
    // Pequena diferença de relógio é tolerada.
    expect(await app.offlineVerdict('u1', agora - 5 * 60_000)).toMatchObject({ ok: true });
  });

  it('sem licença guardada, o uso sem internet não abre e a tela de bloqueio é avisada', async () => {
    const { eventos } = fakeWindow();
    const { app } = await carregar();
    const veredito = await app.offlineVerdict('u1', agora);
    expect(veredito).toEqual({ ok: false, reason: 'missing' });
    app.offlineDenied('missing');
    expect(eventos.at(-1)?.type).toBe(app.OFFLINE_BLOCKED_EVENT);
  });

  it('regra pura: hora do servidor mais recente também conta para o relógio', () => {
    const payload = {
      v: 1 as const,
      userId: 'u',
      businessId: 'b',
      status: 'active' as const,
      issuedAt: agora,
      validUntil: agora + 72 * HORA
    };
    expect(evaluateLicense(payload, { userId: 'u', now: agora + HORA, lastServerTime: agora + 3 * HORA })).toEqual({
      ok: false,
      reason: 'clock'
    });
  });
});

describe('saída da conta', () => {
  it('apaga os dados da loja e mantém preferências e a fila de pedidos ainda não enviados', async () => {
    const { store } = fakeWindow();
    for (const chave of [
      'maispedido_pdv_b1_orders_cache',
      'maispedido_pdv_b1_orders',
      'maispedido:menu-products:b1',
      'maispedido:menu-categories:b1',
      'maispedido_delivery_areas_b1',
      'maispedido_store_address_b1',
      'maispedido_order_alerts_b1',
      'maispedido_order_notifications_b1',
      'maispedido_offline_license',
      'maispedido_pdv_b1_offline_queue',
      'maispedido_pdv_b1_current_draft',
      'maispedido_thermal_printer_b1',
      'maispedido_order_notification_settings_b1',
      'maispedido-theme'
    ])
      store.set(chave, '1');
    const { clearBusinessData } = await import('./session/store');
    clearBusinessData(window.localStorage as Storage);
    expect([...store.keys()].sort()).toEqual([
      'maispedido-theme',
      'maispedido_order_notification_settings_b1',
      'maispedido_pdv_b1_current_draft',
      'maispedido_pdv_b1_offline_queue',
      'maispedido_thermal_printer_b1'
    ]);
  });
});
