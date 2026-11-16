import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontOrder, StorefrontSettings, User } from '../../src/types';
import { DEFAULT_RUSH } from '../../src/utils/prazo';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;
const pausarIfood = vi.fn();
const retomarIfood = vi.fn();

const loja = { id: 'b', userId: 'dono', name: 'Pizzaria' } as Business;
const ajustes = (parcial: Partial<StorefrontSettings> = {}): StorefrontSettings => ({
  id: 'b',
  businessId: 'b',
  slug: 'pizzaria',
  enabled: true,
  acceptingOrders: true,
  deliveryEnabled: true,
  pickupEnabled: true,
  defaultDeliveryFee: 5,
  minimumOrder: 0,
  estimatedDeliveryMinutes: 40,
  estimatedPickupMinutes: 20,
  rush: { ...DEFAULT_RUSH, enabled: true, kitchenCapacity: 2, minutesPerExtraOrder: 10, pauseAboveMinutes: 60 },
  updatedAt: '',
  ...parcial
});
const pedidos = (quantos: number) =>
  Array.from({ length: quantos }, (_, i) => ({ id: `o${i}`, businessId: 'b', status: 'preparing' }) as StorefrontOrder);

async function carregar() {
  vi.resetModules();
  vi.doMock('./ifood/service', () => ({ pauseIfoodUntil: pausarIfood, resumeIfood: retomarIfood }));
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [{ id: 'dono', businessId: 'b' } as User]);
  await repositorio.writeCollection<Business>('businesses', [loja]);
  return { repositorio, prazo: await import('./prazo') };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-prazo-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
  pausarIfood.mockReset().mockResolvedValue('pausa-ifood-1');
  retomarIfood.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  vi.doUnmock('./ifood/service');
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('freio automático da cozinha', () => {
  it('cozinha folgada: não pausa; o prazo mostrado acompanha a fila', async () => {
    const { repositorio, prazo } = await carregar();
    await repositorio.writeCollection('storefront-settings', [ajustes()]);
    await repositorio.writeCollection('storefront-orders', pedidos(3));
    expect(await prazo.checkRush('b')).toBe(false);
    const vivo = await prazo.withLiveEstimate('b', ajustes());
    expect(vivo).toMatchObject({ estimatedDeliveryMinutes: 50, estimatedPickupMinutes: 30 });
  });

  it('passou do limite: pausa o cardápio e o iFood uma vez só, e "voltar agora" desfaz', async () => {
    const { repositorio, prazo } = await carregar();
    await repositorio.writeCollection('storefront-settings', [ajustes()]);
    await repositorio.writeCollection('storefront-orders', pedidos(4)); // 40 + 2×10 = 60 min
    const [primeiro, segundo] = await Promise.all([prazo.checkRush('b'), prazo.checkRush('b')]);
    expect([primeiro, segundo].filter(Boolean)).toHaveLength(1);
    expect(pausarIfood).toHaveBeenCalledTimes(1);
    const [salvo] = await repositorio.readCollection<StorefrontSettings>('storefront-settings');
    expect(salvo.rushPause).toMatchObject({ ifoodInterruptionId: 'pausa-ifood-1' });
    expect(Date.parse(salvo.rushPause!.until) - Date.parse(salvo.rushPause!.startedAt)).toBe(20 * 60_000);

    const { resolvePublicStore } = await import('../routes/storefront');
    const loja = await resolvePublicStore('pizzaria');
    expect(loja?.settings.acceptingOrders).toBe(false);
    expect(loja?.busyUntil).toBe(salvo.rushPause!.until);

    expect(await prazo.endRushPause('b')).toBe(true);
    expect(retomarIfood).toHaveBeenCalledWith('b', 'pausa-ifood-1');
    const [depois] = await repositorio.readCollection<StorefrontSettings>('storefront-settings');
    expect(depois.rushPause).toBeUndefined();
  });

  it('iFood fora do ar não impede a pausa do cardápio', async () => {
    const { repositorio, prazo } = await carregar();
    pausarIfood.mockRejectedValue(new Error('iFood fora'));
    await repositorio.writeCollection('storefront-settings', [ajustes()]);
    await repositorio.writeCollection('storefront-orders', pedidos(6));
    expect(await prazo.checkRush('b')).toBe(true);
    const [salvo] = await repositorio.readCollection<StorefrontSettings>('storefront-settings');
    expect(salvo.rushPause?.until).toBeTruthy();
    expect(salvo.rushPause?.ifoodInterruptionId).toBeUndefined();
  });

  it('sem limite de pausa ou com o cálculo desligado, nunca pausa', async () => {
    const { repositorio, prazo } = await carregar();
    await repositorio.writeCollection('storefront-orders', pedidos(20));
    await repositorio.writeCollection('storefront-settings', [
      ajustes({ rush: { ...DEFAULT_RUSH, enabled: true, pauseAboveMinutes: 0 } })
    ]);
    expect(await prazo.checkRush('b')).toBe(false);
    await repositorio.writeCollection('storefront-settings', [ajustes({ rush: { ...DEFAULT_RUSH, enabled: false } })]);
    expect(await prazo.checkRush('b')).toBe(false);
    expect(pausarIfood).not.toHaveBeenCalled();
  });
});
