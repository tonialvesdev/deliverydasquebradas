import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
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

/**
 * Números ao vivo dos módulos (pedidos novos, cozinha e comandas que não imprimiram).
 * Carregados uma vez no painel e usados pelo Início e pelo menu lateral (sem acesso ainda, nada é buscado).
 */
export function useModuleCounters(access: AccessSummary | undefined) {
  const [counters, setCounters] = useState<ModuleCounters>({});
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
    };
    load();
    const timer = window.setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [orders]);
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
  return { counters: merged, lowStock: null };
}
