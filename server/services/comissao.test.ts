import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Business, StorefrontOrder } from '../../src/types';

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;

const pedido = (businessId: string, createdAt: string, extra: Partial<StorefrontOrder> = {}) =>
  ({
    id: Math.random().toString(36),
    businessId,
    subtotal: 100,
    total: 108,
    status: 'finished',
    marketplace: true,
    createdAt,
    ...extra
  }) as StorefrontOrder;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<Business>('businesses', [
    { id: 'a', name: 'Burguer do Zé' } as Business,
    { id: 'b', name: 'Loja Nova' } as Business
  ]);
  await repositorio.writeCollection<StorefrontOrder>('storefront-orders', [
    pedido('a', '2026-11-10T15:00:00.000Z', { commissionPercent: 12 }),
    pedido('a', '2026-11-20T15:00:00.000Z'),
    pedido('b', '2026-11-15T15:00:00.000Z')
  ]);
  return { servico: await import('./comissao') };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-comissao-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('comissão por loja e fechamento', () => {
  it('a regra da loja vale para o pedido novo; isenção zera até a data', async () => {
    const { servico } = await iniciar();
    expect(await servico.percentualParaPedidoNovo('a')).toBe(12);
    await servico.salvarRegra('a', { percentual: 8 }, 'ana@ddq');
    expect(await servico.percentualParaPedidoNovo('a')).toBe(8);
    await servico.salvarRegra('b', { isentoAte: '2099-12-31' }, 'ana@ddq');
    expect(await servico.percentualParaPedidoNovo('b')).toBe(0);
    expect(await servico.salvarRegra('a', { percentual: 80 }, 'ana@ddq')).toEqual({
      erro: 'O percentual vai de 0 a 50.'
    });
    // Tirar tudo volta para o padrão.
    expect(await servico.salvarRegra('a', { percentual: null, isentoAte: null }, 'ana@ddq')).toBeNull();
    expect(await servico.percentualParaPedidoNovo('a')).toBe(12);
  });

  it('fechamento: pedido com percentual gravado mantém o valor; os antigos seguem a regra de hoje', async () => {
    const { servico } = await iniciar();
    await servico.salvarRegra('a', { percentual: 10 }, 'ana@ddq');
    await servico.salvarRegra('b', { isentoAte: '2026-11-30' }, 'ana@ddq');
    const resultado = await servico.fechamento('2026-11', 12, new Date('2026-12-03T12:00:00Z'));
    if ('erro' in resultado) throw new Error(resultado.erro);
    expect(resultado.fechado).toBe(true);
    // A: 12 (gravado) + 10 (regra atual, pedido antigo) = 22. B: isenta em novembro.
    expect(resultado.linhas.map((linha) => [linha.nome, linha.comissao, linha.situacao])).toEqual([
      ['Burguer do Zé', 22, 'aberto'],
      ['Loja Nova', 0, 'aberto']
    ]);
    expect(resultado.total).toEqual({ pedidos: 3, vendas: 324, comissao: 22, recebido: 0, aReceber: 22 });
  });

  it('só cobra mês encerrado; cobrado e depois pago entram no total recebido', async () => {
    const { servico } = await iniciar();
    const agora = new Date('2026-12-03T12:00:00Z');
    expect(await servico.marcarFechamento('a', '2026-12', 'a_cobrar', 'ana@ddq', agora)).toEqual({
      erro: 'O mês ainda não terminou: a comissão só é cobrada depois do fechamento.'
    });
    const cobrado = await servico.marcarFechamento('a', '2026-11', 'a_cobrar', 'ana@ddq', agora);
    expect(cobrado).toMatchObject({ situacao: 'a_cobrar', cobradoEm: agora.toISOString() });
    await servico.marcarFechamento('a', '2026-11', 'pago', 'ana@ddq', new Date('2026-12-05T12:00:00Z'));
    const resultado = await servico.fechamento('2026-11', 12, agora);
    if ('erro' in resultado) throw new Error(resultado.erro);
    expect(resultado.linhas[0]).toMatchObject({ situacao: 'pago', cobradoEm: agora.toISOString() });
    expect(resultado.total.recebido).toBe(24);
    expect(resultado.total.aReceber).toBe(12);
  });
});
