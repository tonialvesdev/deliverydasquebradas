import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pasta: string;
let fechar: (() => void) | undefined;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-repasses-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  rmSync(pasta, { recursive: true, force: true });
  delete process.env.DELIVERYDQ_DATA_DIR;
});

const entregue = (id: string, entregadorId: string, entregueEm: string, repasseCentavos: number) => ({
  id,
  businessId: 'b1',
  situacao: 'entregue',
  loja: { latitude: 0, longitude: 0 },
  kmEntrega: 2,
  repasseCentavos,
  exigeCodigo: false,
  ofertas: [],
  entregadorId,
  etapa: 'entregue',
  etapas: [],
  entregueEm,
  criadaEm: entregueEm,
  atualizadaEm: entregueEm
});

describe('fechamento semanal dos repasses', () => {
  it('soma a semana, abate até 30% do débito, quita o débito ao pagar e acumula o que fica abaixo de R$ 10', async () => {
    vi.resetModules();
    const repo = await import('../database/repository');
    fechar = repo.closeDatabases;
    await repo.writeCollection('rede-entregadores', [
      { id: 'e1', nome: 'Caio', pix: { tipo: 'cpf', chave: '52998224725' }, documentos: [], historico: [] },
      { id: 'e2', nome: 'Bia', documentos: [], historico: [] }
    ]);
    await repo.writeCollection('rede-chamadas', [
      // Semana de 2/12 (qua) a 8/12 (ter), paga na quarta 9/12.
      entregue('p1', 'e1', '2026-12-03T15:00:00Z', 6_000),
      entregue('p2', 'e1', '2026-12-05T15:00:00Z', 4_000),
      entregue('p3', 'e2', '2026-12-04T15:00:00Z', 800),
      // Fora da semana.
      entregue('p4', 'e1', '2026-12-09T15:00:00Z', 9_999)
    ]);
    await repo.writeCollection('storefront-orders', [{ id: 'p2', businessId: 'b1', gorjeta: 5, createdAt: '' }]);
    await repo.writeCollection('rede-debitos', [
      { id: 'd1', entregadorId: 'e1', pedidoId: 'x', centavos: 2_000, motivo: '', situacao: 'aberto', criadoEm: '2026-11-01' },
      { id: 'd2', entregadorId: 'e1', pedidoId: 'y', centavos: 2_000, motivo: '', situacao: 'aberto', criadoEm: '2026-11-02' }
    ]);
    const { fechamentoDaQuarta, marcarRepasse, repasseDoEntregador } = await import('./repassesRede');
    const linhas = await fechamentoDaQuarta('2026-12-09');
    expect(linhas.map((linha) => [linha.nome, linha.entregas, linha.brutoCentavos, linha.abatidoCentavos, linha.liquidoCentavos, linha.acumula])).toEqual([
      ['Bia', 1, 800, 0, 800, true],
      ['Caio', 2, 10_500, 3_150, 7_350, false]
    ]);
    // Antes da quarta não paga.
    const antes = Date.parse('2026-12-08T12:00:00Z');
    expect(await marcarRepasse('e1', '2026-12-09', 'Fabi', antes)).toMatchObject({ status: 409 });
    const quarta = Date.parse('2026-12-09T15:00:00Z');
    expect(await marcarRepasse('e1', '2026-12-09', 'Fabi', quarta)).toMatchObject({ linha: { situacao: 'pago' } });
    expect(await marcarRepasse('e1', '2026-12-09', 'Fabi', quarta)).toMatchObject({ status: 409 });
    expect(await repo.readCollection('rede-debitos')).toEqual([
      expect.objectContaining({ id: 'd1', centavos: 0, situacao: 'quitado' }),
      expect.objectContaining({ id: 'd2', centavos: 850, situacao: 'aberto' })
    ]);
    // Bia: abaixo de R$ 10, acumula e soma na quarta seguinte.
    expect(await marcarRepasse('e2', '2026-12-09', 'Fabi', quarta)).toMatchObject({ linha: { situacao: 'acumulado' } });
    const seguinte = await fechamentoDaQuarta('2026-12-16');
    expect(seguinte.find((linha) => linha.entregadorId === 'e2')).toMatchObject({ acumuladoCentavos: 800, liquidoCentavos: 800 });
    expect((await repasseDoEntregador('e1', quarta)).debitoAbertoCentavos).toBe(850);
  });
});
