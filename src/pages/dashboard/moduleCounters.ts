import { useEffect, useState } from 'react';
import { api, type StockAlerts } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import type { AccessSummary } from '../../types';
import type { ModuleCounter } from './moduleCatalog';

export type ModuleCounters = Partial<Record<ModuleCounter, number>>;

export const COUNTER_TEXT: Record<ModuleCounter, (count: number) => string> = {
  waiting: (count) => (count === 1 ? '1 pedido aguardando' : `${count} pedidos aguardando`),
  preparing: (count) => (count === 1 ? '1 em preparo' : `${count} em preparo`),
  recovery: (count) => (count === 1 ? '1 pedido abandonado' : `${count} pedidos abandonados`),
  atRisk: (count) => (count === 1 ? '1 cliente em risco' : `${count} clientes em risco`),
  lowStock: (count) => (count === 1 ? '1 insumo em falta' : `${count} insumos em falta`),
  printProblems: (count) => (count === 1 ? '1 comanda com erro' : `${count} comandas com erro`)
};

/** Insumos abaixo do estoque mínimo, para o aviso discreto do Início (só para quem vê o estoque). */
function useLowStock(access: AccessSummary | undefined) {
  const [alerts, setAlerts] = useState<StockAlerts | null>(null);
  const allowed = Boolean(access && (access.permissions.includes('menu') || access.permissions.includes('reports')));
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    const load = () =>
      api
        .stockAlerts()
        .then((result) => {
          if (active) setAlerts(result);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 120_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [allowed]);
  return alerts;
}

/**
 * Números ao vivo dos módulos (pedidos, cozinha, recuperador, clientes em risco e estoque).
 * Carregados uma vez no painel e usados pelo Início e pelo menu lateral (sem acesso ainda, nada é buscado).
 */
export function useModuleCounters(access: AccessSummary | undefined) {
  const [counters, setCounters] = useState<ModuleCounters>({});
  const crm = Boolean(access?.features.includes('crm') && access.permissions.includes('customers'));
  const orders = Boolean(access && (access.permissions.includes('orders') || access.permissions.includes('kitchen')));
  useEffect(() => {
    let active = true;
    const load = () => {
      // Aba em segundo plano não busca nada: os números voltam a atualizar quando ela aparece.
      if (document.hidden) return;
      if (orders)
        api
          .storefrontOrders()
          .then((orders) => {
            if (active)
              setCounters((current) => ({
                ...current,
                waiting: orders.filter((order) => order.status === 'waiting').length,
                preparing: orders.filter((order) => order.status === 'preparing').length
              }));
          })
          .catch(() => undefined);
      // Comandas que não imprimiram: o número vermelho na Fila de impressão chama a atenção no menu.
      if (orders)
        api
          .printJobs()
          .then((jobs) => {
            if (active)
              setCounters((current) => ({
                ...current,
                printProblems: jobs.filter((job) => job.status === 'failed').length
              }));
          })
          .catch(() => undefined);
      if (!crm) return;
      api
        .retentionRecovery()
        .then((summary) => {
          if (active)
            setCounters((current) => ({
              ...current,
              recovery: summary.carts.filter((cart) => cart.status === 'open').length
            }));
        })
        .catch(() => undefined);
      api
        .crmCustomers()
        .then((customers) => {
          if (active)
            setCounters((current) => ({
              ...current,
              atRisk: customers.filter((customer) => customer.stage === 'at_risk').length
            }));
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [crm, orders]);
  const lowStock = useLowStock(access);
  // Aguardando e em preparo pelos pedidos ao vivo (a mesma conexão do PDV e da Cozinha): cancelar ou mudar de
  // etapa muda o número na hora, sem esperar a leitura de 60 segundos.
  const feed = useLiveFeed();
  const live =
    orders && feed.orders
      ? {
          waiting: feed.orders.filter((order) => order.status === 'waiting').length,
          preparing: feed.orders.filter((order) => order.status === 'preparing').length
        }
      : {};
  const merged = { ...counters, ...live };
  return { counters: lowStock?.count ? { ...merged, lowStock: lowStock.count } : merged, lowStock };
}
