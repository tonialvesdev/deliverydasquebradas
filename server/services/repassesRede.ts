import type { StorefrontOrder } from '../../src/types';
import { findOne, mutateCollection, readCollection } from '../database/repository';
import {
  calcularRepasse,
  pausadoPorDebito,
  quartaDoPagamento,
  semanaDaQuarta
} from '../../src/utils/repasses';
import { COLECAO_CHAMADAS, COLECAO_DEBITOS, type Chamada, type DebitoRede } from './despachoRede';
import { todosEntregadores } from './redeEntregadores';

/**
 * Fechamento semanal dos repasses (src/utils/repasses): cada quarta paga as entregas da semana anterior. A Central
 * confere, faz o Pix na chave do CPF do entregador e marca como pago; o abatimento quita os débitos mais antigos.
 */

export const COLECAO_REPASSES = 'rede-repasses';

export type RepasseGuardado = {
  /** `${entregadorId}:${quarta}` */
  id: string;
  entregadorId: string;
  quarta: string;
  entregas: number;
  brutoCentavos: number;
  acumuladoCentavos: number;
  abatidoCentavos: number;
  liquidoCentavos: number;
  situacao: 'pago' | 'acumulado';
  /** Acumulado (abaixo do mínimo): a quarta em que foi somado. */
  levadoPara?: string;
  em: string;
  por: string;
};

export type LinhaDoRepasse = {
  entregadorId: string;
  nome: string;
  pix: string;
  quarta: string;
  entregas: number;
  /** Gorjetas dos clientes (já dentro do bruto). */
  gorjetasCentavos: number;
  brutoCentavos: number;
  acumuladoCentavos: number;
  debitoAbertoCentavos: number;
  abatidoCentavos: number;
  liquidoCentavos: number;
  acumula: boolean;
  situacao: 'aberto' | 'pago' | 'acumulado';
  pausado: boolean;
  pagoEm?: string;
};

export async function debitosAbertos() {
  const porEntregador = new Map<string, number>();
  for (const debito of await readCollection<DebitoRede>(COLECAO_DEBITOS))
    if (debito.situacao === 'aberto')
      porEntregador.set(debito.entregadorId, (porEntregador.get(debito.entregadorId) ?? 0) + debito.centavos);
  return porEntregador;
}

/** Quem está pausado por débito (acima de R$ 150): fica fora das ofertas. */
export async function pausadosPorDebito() {
  const pausados = new Set<string>();
  for (const [id, centavos] of await debitosAbertos()) if (pausadoPorDebito(centavos)) pausados.add(id);
  return pausados;
}

const mascararPix = (chave: string) => (chave.length > 6 ? `${chave.slice(0, 3)}…${chave.slice(-2)}` : chave);

/** Linhas do fechamento de uma quarta: entregas da semana, acumulado anterior, débitos e o que já foi pago. */
export async function fechamentoDaQuarta(quarta: string): Promise<LinhaDoRepasse[]> {
  const { de, ate } = semanaDaQuarta(quarta);
  const [chamadas, guardados, entregadores, debitos] = await Promise.all([
    readCollection<Chamada>(COLECAO_CHAMADAS),
    readCollection<RepasseGuardado>(COLECAO_REPASSES),
    todosEntregadores(),
    debitosAbertos()
  ]);
  const porEntregador = new Map<string, { entregas: number; centavos: number; gorjetas: number }>();
  for (const chamada of chamadas) {
    if (chamada.situacao !== 'entregue' || !chamada.entregadorId || !chamada.entregueEm) continue;
    const quando = Date.parse(chamada.entregueEm);
    if (quando < de || quando >= ate) continue;
    // Gorjeta do cliente: 100% do entregador, soma no repasse (só pedido entregue de verdade).
    const pedido =
      !chamada.resultado || chamada.resultado === 'entregue'
        ? await findOne<StorefrontOrder>('storefront-orders', chamada.id)
        : null;
    const gorjeta = Math.round((pedido?.gorjeta ?? 0) * 100);
    const atual = porEntregador.get(chamada.entregadorId) ?? { entregas: 0, centavos: 0, gorjetas: 0 };
    porEntregador.set(chamada.entregadorId, {
      entregas: atual.entregas + 1,
      centavos: atual.centavos + chamada.repasseCentavos + gorjeta,
      gorjetas: atual.gorjetas + gorjeta
    });
  }
  // Acumulados de quartas anteriores ainda não somados (ou somados nesta).
  const acumulados = new Map<string, number>();
  for (const item of guardados)
    if (item.situacao === 'acumulado' && item.quarta < quarta && (!item.levadoPara || item.levadoPara === quarta)) {
      acumulados.set(item.entregadorId, (acumulados.get(item.entregadorId) ?? 0) + item.liquidoCentavos);
      if (!porEntregador.has(item.entregadorId))
        porEntregador.set(item.entregadorId, { entregas: 0, centavos: 0, gorjetas: 0 });
    }
  const linhas: LinhaDoRepasse[] = [];
  for (const [entregadorId, semana] of porEntregador) {
    const entregador = entregadores.find((item) => item.id === entregadorId);
    const guardado = guardados.find((item) => item.id === `${entregadorId}:${quarta}`);
    const debito = debitos.get(entregadorId) ?? 0;
    const calculo = guardado
      ? { ...guardado, acumula: guardado.situacao === 'acumulado' }
      : calcularRepasse(semana.centavos, debito, acumulados.get(entregadorId) ?? 0);
    linhas.push({
      entregadorId,
      nome: entregador?.nome ?? 'Entregador',
      pix: entregador?.pix ? mascararPix(entregador.pix.chave) : 'sem chave',
      quarta,
      entregas: semana.entregas,
      gorjetasCentavos: semana.gorjetas,
      brutoCentavos: calculo.brutoCentavos,
      acumuladoCentavos: calculo.acumuladoCentavos,
      debitoAbertoCentavos: debito,
      abatidoCentavos: calculo.abatidoCentavos,
      liquidoCentavos: calculo.liquidoCentavos,
      acumula: calculo.acumula,
      situacao: guardado?.situacao ?? 'aberto',
      pausado: pausadoPorDebito(debito),
      pagoEm: guardado?.situacao === 'pago' ? guardado.em : undefined
    });
  }
  return linhas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/**
 * Marca o repasse de um entregador numa quarta: pago (o Pix foi feito) ou acumulado (abaixo de R$ 10). O abatimento
 * quita os débitos mais antigos primeiro.
 */
export async function marcarRepasse(entregadorId: string, quarta: string, por: string, agora = Date.now()) {
  const linha = (await fechamentoDaQuarta(quarta)).find((item) => item.entregadorId === entregadorId);
  if (!linha) return { erro: 'Nada a pagar para este entregador nesta quarta.', status: 404 } as const;
  if (linha.situacao !== 'aberto') return { erro: 'Este repasse já foi marcado.', status: 409 } as const;
  if (quarta > quartaDoPagamento(agora) || Date.parse(`${quarta}T03:00:00Z`) > agora)
    return { erro: 'Só dá para pagar a partir da quarta-feira do repasse.', status: 409 } as const;
  const em = new Date(agora).toISOString();
  const situacao = linha.acumula ? ('acumulado' as const) : ('pago' as const);
  await mutateCollection<RepasseGuardado, true>(COLECAO_REPASSES, (lista) => ({
    items: [
      // Acumulados anteriores passam a contar nesta quarta.
      ...lista.map((item) =>
        item.entregadorId === entregadorId && item.situacao === 'acumulado' && item.quarta < quarta && !item.levadoPara
          ? { ...item, levadoPara: quarta }
          : item
      ),
      {
        id: `${entregadorId}:${quarta}`,
        entregadorId,
        quarta,
        entregas: linha.entregas,
        brutoCentavos: linha.brutoCentavos,
        acumuladoCentavos: linha.acumuladoCentavos,
        abatidoCentavos: linha.abatidoCentavos,
        liquidoCentavos: linha.liquidoCentavos,
        situacao,
        em,
        por
      }
    ],
    result: true
  }));
  if (situacao === 'pago' && linha.abatidoCentavos > 0) {
    let resta = linha.abatidoCentavos;
    await mutateCollection<DebitoRede, true>(COLECAO_DEBITOS, (lista) => ({
      items: [...lista]
        .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
        .map((debito) => {
          if (debito.entregadorId !== entregadorId || debito.situacao !== 'aberto' || resta <= 0) return debito;
          const usado = Math.min(resta, debito.centavos);
          resta -= usado;
          return usado === debito.centavos
            ? { ...debito, centavos: 0, situacao: 'quitado' as const }
            : { ...debito, centavos: debito.centavos - usado };
        }),
      result: true
    }));
  }
  return { linha: (await fechamentoDaQuarta(quarta)).find((item) => item.entregadorId === entregadorId)! };
}

/** Para o app: a próxima quarta (estimativa), o débito em aberto e os últimos repasses. */
export async function repasseDoEntregador(entregadorId: string, agora = Date.now()) {
  const proxima = quartaDoPagamento(agora);
  const [linhas, guardados, debitos] = await Promise.all([
    fechamentoDaQuarta(proxima),
    readCollection<RepasseGuardado>(COLECAO_REPASSES),
    debitosAbertos()
  ]);
  const debito = debitos.get(entregadorId) ?? 0;
  return {
    proxima: linhas.find((item) => item.entregadorId === entregadorId) ?? null,
    quarta: proxima,
    debitoAbertoCentavos: debito,
    pausado: pausadoPorDebito(debito),
    ultimos: guardados
      .filter((item) => item.entregadorId === entregadorId)
      .sort((a, b) => b.quarta.localeCompare(a.quarta))
      .slice(0, 8)
      .map(({ quarta, liquidoCentavos, abatidoCentavos, situacao, em }) => ({
        quarta,
        liquidoCentavos,
        abatidoCentavos,
        situacao,
        em
      }))
  };
}
