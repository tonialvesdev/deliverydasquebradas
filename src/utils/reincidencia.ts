import type { StorefrontOrder } from '../types';

/**
 * Cliente que recusa ou não atende o entregador (decisão do dono, 2026-12-04): na 2ª vez em 60 dias aparece um
 * aviso no próximo pedido; da 3ª em diante, a entrega só sai com o pagamento antecipado (Pix). Conta em todas as
 * lojas, pelo telefone.
 */
export const JANELA_DA_REINCIDENCIA_DIAS = 60;
export const AVISO_A_PARTIR_DE = 2;
export const SO_PIX_A_PARTIR_DE = 3;

const digitos = (texto: string | undefined) => (texto ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');

export function ocorrenciasNaPorta(pedidos: StorefrontOrder[], telefone: string | undefined, agora = Date.now()) {
  const alvo = digitos(telefone);
  if (alvo.length < 10) return 0;
  const desde = agora - JANELA_DA_REINCIDENCIA_DIAS * 86_400_000;
  return pedidos.filter(
    (pedido) =>
      pedido.clienteAusente &&
      Date.parse(pedido.clienteAusente.fotoEm) >= desde &&
      digitos(pedido.customerPhone) === alvo
  ).length;
}

export function regraDaPorta(ocorrencias: number) {
  return { aviso: ocorrencias >= AVISO_A_PARTIR_DE, soPix: ocorrencias >= SO_PIX_A_PARTIR_DE };
}

export const MENSAGEM_SO_PIX =
  'Este telefone teve entregas recusadas ou sem resposta. Para receber em casa, pague com Pix antes da entrega.';
export const MENSAGEM_DE_AVISO =
  'Atenção: este telefone já teve entregas recusadas ou sem resposta. Na próxima, a entrega só sai com o Pix pago antes.';
