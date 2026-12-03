import { afterEach, describe, expect, it, vi } from 'vitest';

const loja = { latitude: -23.55, longitude: -46.63 };
const cliente = { latitude: -23.56, longitude: -46.63 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('rota pelas ruas (openrouteservice)', () => {
  it('sem a chave usa a estimativa e não chama o serviço', async () => {
    vi.stubEnv('ORS_API_KEY', '');
    const busca = vi.fn();
    vi.stubGlobal('fetch', busca);
    const { kmDaRota, minutosAteLoja } = await import('./rotas');
    expect(await kmDaRota(loja, cliente)).toBe(1.4);
    expect(await minutosAteLoja([cliente], loja)).toBeNull();
    expect(busca).not.toHaveBeenCalled();
  });

  it('com a chave usa a distância da rota e guarda em cache', async () => {
    vi.stubEnv('ORS_API_KEY', 'chave-de-teste');
    const busca = vi.fn(async () => new Response(JSON.stringify({ routes: [{ summary: { distance: 2345 } }] })));
    vi.stubGlobal('fetch', busca);
    const { kmDaRota } = await import('./rotas');
    expect(await kmDaRota(loja, cliente)).toBe(2.3);
    expect(await kmDaRota(loja, cliente)).toBe(2.3);
    expect(busca).toHaveBeenCalledTimes(1);
    const [url, opcoes] = busca.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/directions/driving-car');
    expect((opcoes.headers as Record<string, string>).Authorization).toBe('chave-de-teste');
  });

  it('serviço fora do ar: volta para a estimativa', async () => {
    vi.stubEnv('ORS_API_KEY', 'chave-de-teste');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('erro', { status: 503 }))
    );
    const { kmDaRota, minutosAteLoja } = await import('./rotas');
    expect(await kmDaRota(loja, cliente)).toBe(1.4);
    expect(await minutosAteLoja([cliente], loja)).toBeNull();
  });

  it('matriz: minutos de cada entregador até a loja', async () => {
    vi.stubEnv('ORS_API_KEY', 'chave-de-teste');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ durations: [[300], [null], [30]] })))
    );
    const { minutosAteLoja } = await import('./rotas');
    expect(await minutosAteLoja([cliente, cliente, cliente], loja)).toEqual([5, null, 1]);
  });
});
