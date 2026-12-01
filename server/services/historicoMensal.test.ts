import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLAN_CATALOG } from '../../src/config/planos';
import type { MonthlyResult } from './historicoMensal';

/** Histórico mês a mês do painel de Assinaturas: o mês em andamento é guardado e, na virada, fechado. */
vi.setConfig({ testTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let fechar: (() => void) | undefined;

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-historico-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  delete process.env.DATABASE_URL;
  delete process.env.DOLAR_REAL;
  delete process.env.HABILITAR_DEMO;
});

afterEach(() => {
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

const PRECO_CRM = PLAN_CATALOG.find((plano) => plano.id === 'crm')!.price;
const NOVEMBRO = '2026-11-01T00:00:00.000Z';

async function preparar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const historico = await import('./historicoMensal');
  await repositorio.writeCollection('users', [
    { id: 'u1', name: 'Ana', email: 'ana@loja.com', role: 'user', createdAt: '2026-09-01T12:00:00.000Z' }
  ]);
  await repositorio.writeCollection('subscriptions', [
    {
      id: 's1',
      userId: 'u1',
      planId: 'crm',
      status: 'active',
      currentPeriodEndsAt: '2099-01-01T00:00:00.000Z',
      createdAt: '2026-10-01T12:00:00.000Z',
      updatedAt: '2026-10-01T12:00:00.000Z'
    }
  ]);
  await repositorio.writeCollection('admin-fixed-costs', [{ id: 'f1', name: 'Servidor', monthlyBrl: 50 }]);
  // O CRM foi comprado pelo sistema: um Pix pago em novembro.
  await repositorio.writeCollection('plan-charges', [
    {
      id: 'pix1',
      userId: 'u1',
      planId: 'crm',
      amountCents: Math.round(PRECO_CRM * 100),
      status: 'paid',
      paidAt: '2026-11-03T15:00:00.000Z',
      periodEndsAt: '2099-01-01T00:00:00.000Z',
      createdAt: '2026-11-03T15:00:00.000Z',
      updatedAt: '2026-11-03T15:00:00.000Z'
    }
  ]);
  const uso = (custo: number) =>
    repositorio.writeCollection('agent-usage', [
      { id: 'a1', userId: 'u1', agentId: 'leo', periodStart: NOVEMBRO, count: 3, costMicros: custo, updatedAt: '' }
    ]);
  const guardados = () => repositorio.readCollection<MonthlyResult>('admin-monthly-results');
  return { repositorio, historico, uso, guardados };
}

describe('histórico mês a mês', () => {
  it('guarda o mês em andamento e, na virada, fecha o anterior com o custo final de IA', async () => {
    const { repositorio, historico, uso, guardados } = await preparar();
    await uso(2_000_000);
    // Dia 20 de novembro: US$ 2 de IA até agora (R$ 11 com o dólar a 5,50).
    const parcial = await historico.saveMonthlyResults(new Date('2026-11-20T15:00:00.000Z'));
    expect(parcial).toMatchObject({ month: '2026-11', closed: false, revenueBrl: PRECO_CRM, aiCostBrl: 11 });
    expect(parcial.aiCostProjectedBrl).toBeGreaterThan(11);
    expect(parcial.accounts).toEqual({ active: 1, manual: 0, trial: 0, inactive: 0 });

    // Até o fim do mês a IA gastou mais; os custos fixos mudam já em dezembro.
    await uso(3_000_000);
    await repositorio.writeCollection('admin-fixed-costs', [{ id: 'f1', name: 'Servidor', monthlyBrl: 80 }]);
    // 1h da manhã do dia 1º em Brasília (4h em UTC): novembro fecha.
    await historico.saveMonthlyResults(new Date('2026-12-01T04:00:00.000Z'));
    const [novembro, dezembro] = (await guardados()).sort((a, b) => a.month.localeCompare(b.month));
    expect(novembro).toMatchObject({
      month: '2026-11',
      closed: true,
      aiCostBrl: 16.5,
      aiCostProjectedBrl: 16.5,
      fixedCostsBrl: 50,
      profitBrl: Math.round((PRECO_CRM - 16.5 - 50) * 100) / 100
    });
    expect(dezembro).toMatchObject({ month: '2026-12', closed: false, fixedCostsBrl: 80, aiCostBrl: 0 });

    // Fechado, o mês não muda mais.
    await uso(9_000_000);
    await historico.saveMonthlyResults(new Date('2026-12-02T12:00:00.000Z'));
    expect((await guardados()).find((item) => item.month === '2026-11')).toEqual(novembro);
  });

  it('no painel, o mês em andamento vem calculado na hora e o mês passado ainda aberto sai fechado', async () => {
    const { historico, uso } = await preparar();
    await uso(2_000_000);
    await historico.saveMonthlyResults(new Date('2026-11-30T23:00:00.000Z'));
    // O servidor ficou desligado na virada: dezembro abre sem o fechamento de novembro guardado.
    const agora = await historico.liveMonth(new Date('2026-12-01T10:00:00.000Z'));
    const lista = await historico.monthlyHistory(agora.result, agora);
    expect(lista.map((item) => [item.month, item.closed])).toEqual([
      ['2026-11', true],
      ['2026-12', false]
    ]);
    expect(lista[0].aiCostBrl).toBe(11);
  });
});
