import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OpeningHours, StorefrontOrder } from '../../src/types';
import { buildDailyReport, cancellationText, dayClosedAt } from './gestorDante';

const enviados: { from: string; to: string; text: string }[] = [];
vi.mock('./whatsapp', () => ({
  getConnectionForBusiness: async (id: string) => (id === 'b1' ? { provider: 'web' } : null),
  sendWhatsAppText: async (from: string, to: string, text: string) => {
    enviados.push({ from, to, text });
    return 'msg-1';
  }
}));

/** Horário de São Paulo (UTC-3) em ISO. */
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);
// 2026-11-20 é uma sexta-feira.
const sexta = '2026-11-20';

function horario(turnos: Record<number, [string, string][]>): OpeningHours {
  return {
    enabled: true,
    week: Array.from({ length: 7 }, (_, dia) => (turnos[dia] ?? []).map(([start, end]) => ({ start, end })))
  };
}

describe('quando o dia da loja termina', () => {
  const noite = horario({ 5: [['18:00', '23:00']] });

  it('manda pouco depois de fechar, e não durante o expediente', () => {
    expect(dayClosedAt(noite, sp(sexta, '22:30'))).toBeNull();
    expect(dayClosedAt(noite, sp(sexta, '23:10'))?.toISOString()).toBe(sp(sexta, '23:00').toISOString());
    // Passou de 1h30: fica para o próximo dia.
    expect(dayClosedAt(noite, sp(sexta, '23:50'))).not.toBeNull();
    expect(dayClosedAt(noite, sp('2026-11-21', '01:00'))).toBeNull();
  });

  it('pausa de almoço não é o fim do dia', () => {
    const doisTurnos = horario({
      5: [
        ['11:00', '15:00'],
        ['18:00', '23:00']
      ]
    });
    expect(dayClosedAt(doisTurnos, sp(sexta, '15:10'))).toBeNull();
    expect(dayClosedAt(doisTurnos, sp(sexta, '23:05'))).not.toBeNull();
  });

  it('turno que passa da meia-noite fecha no dia seguinte', () => {
    const madrugada = horario({ 5: [['18:00', '02:00']] });
    expect(dayClosedAt(madrugada, sp(sexta, '23:30'))).toBeNull();
    expect(dayClosedAt(madrugada, sp('2026-11-21', '02:15'))?.toISOString()).toBe(
      sp('2026-11-21', '02:00').toISOString()
    );
  });

  it('sem horário cadastrado, o resumo sai às 23:30', () => {
    expect(dayClosedAt(undefined, sp(sexta, '23:00'))).toBeNull();
    expect(dayClosedAt(undefined, sp(sexta, '23:31'))?.toISOString()).toBe(sp(sexta, '23:30').toISOString());
  });
});

const pedido = (n: number, extra: Partial<StorefrontOrder> = {}): StorefrontOrder =>
  ({
    id: `p${n}`,
    businessId: 'b1',
    orderNumber: 100 + n,
    customerName: 'Ana Souza',
    customerPhone: '21999990000',
    fulfillment: 'delivery',
    items: [{ productId: 'x', name: 'X-Burguer', quantity: 2, unitPrice: 20, total: 40 }],
    subtotal: 40,
    deliveryFee: 0,
    total: 40,
    payment: 'pix',
    status: 'finished',
    source: 'site',
    createdAt: sp(sexta, '20:10').toISOString(),
    updatedAt: sp(sexta, '20:10').toISOString(),
    ...extra
  }) as StorefrontOrder;

describe('resumo do dia', () => {
  it('soma só o período, separa os cancelados e compara com a semana passada', () => {
    const pedidos = [
      pedido(1),
      pedido(2, { total: 60, source: 'ifood', payment: 'card' }),
      pedido(3, { status: 'cancelled', total: 25 }),
      pedido(4, { createdAt: sp('2026-11-19', '20:00').toISOString() }),
      // Sexta passada: R$ 50.
      pedido(5, { total: 50, createdAt: sp('2026-11-13', '20:00').toISOString() })
    ];
    const resumo = buildDailyReport({ name: 'Texas Burger' }, pedidos, sp(sexta, '18:00'), sp(sexta, '23:05'), pedidos);
    expect(resumo.orders).toBe(2);
    expect(resumo.revenue).toBe(100);
    expect(resumo.text).toContain('Texas Burger');
    expect(resumo.text).toContain('sexta');
    expect(resumo.text).toMatch(/Faturamento: \*R\$\s100,00\*/);
    expect(resumo.text).toMatch(/ticket médio R\$\s50,00/);
    expect(resumo.text).toMatch(/Cancelados: 1 \(R\$\s25,00\)/);
    expect(resumo.text).toContain('iFood: 1');
    expect(resumo.text).toContain('1. X-Burguer · 4');
    expect(resumo.text).toContain('Horário de pico: 20h');
    expect(resumo.text).toContain('+100% no faturamento');
    expect(resumo.text).toContain('Dante');
  });

  it('dia sem pedidos também avisa', () => {
    const resumo = buildDailyReport({ name: 'Texas Burger' }, [], sp(sexta, '18:00'), sp(sexta, '23:05'));
    expect(resumo.text).toContain('nenhum pedido');
  });
});

describe('aviso de pedido cancelado', () => {
  it('traz número, cliente, valor, motivo e se o Pix voltou', () => {
    const texto = cancellationText(
      { name: 'Texas Burger' },
      pedido(7, {
        status: 'cancelled',
        total: 42.5,
        cancelReason: 'customer_gave_up',
        onlinePayment: { provider: 'mercadopago', kind: 'pix', status: 'refunded', amount: 42.5 } as never
      }),
      'preparing'
    );
    expect(texto).toContain('Pedido #107 cancelado');
    expect(texto).toContain('Ana Souza');
    expect(texto).toMatch(/R\$\s42,50/);
    expect(texto).toContain('Cliente desistiu');
    expect(texto).toContain('devolvido automaticamente');
    expect(texto).toContain('estava em preparo');
  });
});

describe('envio pelo WhatsApp do responsável', () => {
  let pasta: string;
  let fechar: (() => void) | undefined;
  const original = process.env.DELIVERYDQ_DATA_DIR;
  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'mp-dante-'));
    process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
    enviados.length = 0;
  });
  afterEach(() => {
    fechar?.();
    rmSync(pasta, { recursive: true, force: true });
    if (original === undefined) delete process.env.DELIVERYDQ_DATA_DIR;
    else process.env.DELIVERYDQ_DATA_DIR = original;
  });

  async function carregar(alertas = { dailyReport: true, cancellations: true }) {
    fechar?.();
    fechar = undefined;
    vi.resetModules();
    const repo = await import('../database/repository');
    fechar = repo.closeDatabases;
    await repo.writeCollection('businesses', [
      { id: 'b1', name: 'Texas Burger', ownerWhatsapp: '(21) 97031-6482', ownerAlerts: alertas }
    ]);
    await repo.writeCollection('storefront-orders', [pedido(1)]);
    return { ...repo, ...(await import('./gestorDante')) };
  }

  it('cancelamento vai na hora para o responsável; desligado, não vai', async () => {
    const dante = await carregar();
    expect(await dante.notifyCancellation(pedido(1, { status: 'cancelled' }), 'waiting')).toBe(true);
    expect(enviados).toEqual([expect.objectContaining({ from: 'b1', to: '5521970316482' })]);

    const desligado = await carregar({ dailyReport: true, cancellations: false });
    enviados.length = 0;
    expect(await desligado.notifyCancellation(pedido(1, { status: 'cancelled' }), 'waiting')).toBe(false);
    expect(enviados).toHaveLength(0);
  });

  it('o resumo sai uma vez por dia, depois de fechar', async () => {
    const dante = await carregar();
    expect(await dante.runDailyReports(sp(sexta, '23:35'))).toBe(1);
    expect(enviados[0].text).toContain('Resumo do dia');
    expect(await dante.runDailyReports(sp(sexta, '23:36'))).toBe(0);
    expect(enviados).toHaveLength(1);
  });
});
