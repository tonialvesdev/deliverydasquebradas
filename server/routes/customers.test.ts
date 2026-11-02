import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Customer, StorefrontOrder } from '../../src/types';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  return { ...repositorio, ...(await import('./storefront')) };
}

const pedido = (id: string, parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id,
  publicToken: id,
  businessId: 'b',
  orderNumber: 1,
  customerName: 'Ana',
  customerPhone: '(21) 98888-1111',
  fulfillment: 'pickup',
  items: [],
  subtotal: 50,
  deliveryFee: 0,
  total: 50,
  payment: 'pix',
  status: 'finished',
  createdAt: `2026-10-2${id}T12:00:00.000Z`,
  updatedAt: '',
  ...parcial
});

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-cliente-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
});

describe('cadastro do cliente', () => {
  it('recalcula pedidos e gasto, e corrige quando um pedido é cancelado', async () => {
    const { readCollection, refreshCustomer, writeCollection } = await carregar();
    await writeCollection<StorefrontOrder>('storefront-orders', [
      pedido('1', { total: 40 }),
      pedido('2', { total: 60 }),
      pedido('3', { total: 999, totalPending: true })
    ]);
    await refreshCustomer(pedido('2'));
    let [cliente] = await readCollection<Customer>('customers');
    expect(cliente).toMatchObject({
      totalOrders: 2,
      totalSpent: 100,
      averageTicket: 50,
      lastOrderAt: '2026-10-22T12:00:00.000Z'
    });

    await writeCollection<StorefrontOrder>('storefront-orders', [
      pedido('1', { total: 40 }),
      pedido('2', { total: 60, status: 'cancelled' })
    ]);
    await refreshCustomer(pedido('2'));
    [cliente] = await readCollection<Customer>('customers');
    expect(cliente).toMatchObject({ totalOrders: 1, totalSpent: 40, lastOrderAt: '2026-10-21T12:00:00.000Z' });
  });

  it('não cria cliente sem telefone válido nem só com pedidos cancelados', async () => {
    const { readCollection, refreshCustomer, writeCollection } = await carregar();
    await writeCollection<StorefrontOrder>('storefront-orders', [pedido('1', { status: 'cancelled' })]);
    expect(await refreshCustomer(pedido('1', { customerPhone: '123' }))).toBe('');
    await refreshCustomer(pedido('1'));
    expect(await readCollection<Customer>('customers')).toEqual([]);
  });
});
