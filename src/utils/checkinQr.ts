/**
 * Check-in por QR na loja: o lojista liga, imprime o QR (na térmica) e o entregador da rede lê o QR ao chegar — ou
 * digita os 6 números impressos embaixo dele. O QR vale 7 dias ou 1 mês (escolha do lojista); vencido, para de
 * valer e o gestor pede para imprimir outro.
 */

export type ValidadeDoCheckin = 7 | 30;

export type CheckinDaLoja = {
  /** = id da loja */
  id: string;
  ligado: boolean;
  dias: ValidadeDoCheckin;
  /** 6 números: é o que o QR carrega e o que aparece impresso embaixo dele. */
  codigo: string;
  criadoEm: string;
  expiraEm: string;
};

export const PREFIXO_DO_QR = 'DDQ-CHECKIN:';
/** Aviso no gestor quando falta isso (ou menos) para vencer. */
export const DIAS_DE_AVISO = 2;

export const validadeValida = (valor: unknown): ValidadeDoCheckin => (valor === 30 ? 30 : 7);

export function novoCheckin(
  lojaId: string,
  dias: ValidadeDoCheckin,
  ligado: boolean,
  agora: number,
  sortear: () => number = Math.random
): CheckinDaLoja {
  const codigo = String(Math.floor(sortear() * 1_000_000)).padStart(6, '0');
  return {
    id: lojaId,
    ligado,
    dias,
    codigo,
    criadoEm: new Date(agora).toISOString(),
    expiraEm: new Date(agora + dias * 86_400_000).toISOString()
  };
}

/** O QR está valendo: ligado e dentro da validade. */
export const checkinValendo = (checkin: CheckinDaLoja | undefined, agora: number) =>
  Boolean(checkin?.ligado && Date.parse(checkin.expiraEm) > agora);

/** Situação para o gestor: desligado, valendo, vencendo (aviso) ou vencido (imprimir outro). */
export function situacaoDoCheckin(checkin: CheckinDaLoja | undefined, agora: number) {
  if (!checkin?.ligado) return 'desligado' as const;
  const falta = Date.parse(checkin.expiraEm) - agora;
  if (falta <= 0) return 'vencido' as const;
  return falta <= DIAS_DE_AVISO * 86_400_000 ? ('vencendo' as const) : ('valendo' as const);
}

/** Lê o que veio do QR ou do teclado: aceita o texto do QR ou só os 6 números. */
export function codigoLido(texto: string) {
  const limpo = texto.trim().replace(PREFIXO_DO_QR, '');
  const numeros = limpo.replace(/\D/g, '');
  return numeros.length === 6 ? numeros : '';
}
