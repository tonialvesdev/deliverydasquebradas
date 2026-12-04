/**
 * Frete e repasse da rede, configuráveis na Central (a equipe da empresa decide os valores; o padrão é o que o
 * sistema usava antes). Campanhas de frete grátis ou com desconto dizem quem paga a diferença; o repasse do
 * entregador nunca diminui por causa de campanha. Gorjeta é 100% do entregador.
 */

export type ConfigDaRede = {
  repasseBaseCentavos: number;
  repasseKmIncluido: number;
  repassePorKmCentavos: number;
  noite: { ligado: boolean; aPartirDe: string; ate: string; centavos: number };
  chuva: { ligado: boolean; centavos: number };
  gorjeta: { ligada: boolean; opcoesCentavos: number[] };
  atualizadoEm?: string;
  por?: string;
};

export const CONFIG_PADRAO: ConfigDaRede = {
  repasseBaseCentavos: 600,
  repasseKmIncluido: 2,
  repassePorKmCentavos: 150,
  noite: { ligado: false, aPartirDe: '22:00', ate: '05:00', centavos: 200 },
  chuva: { ligado: false, centavos: 200 },
  gorjeta: { ligada: false, opcoesCentavos: [200, 500, 1000] }
};

export type AdicionalDoRepasse = { tipo: 'noite' | 'chuva'; centavos: number };

/** Hora (HH:MM) no horário de Brasília. */
export const horaSP = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString().slice(11, 16);

/** Dentro da faixa da noite (que pode virar o dia, ex.: 22:00 até 05:00). */
export function naFaixa(hora: string, de: string, ate: string) {
  return de <= ate ? hora >= de && hora < ate : hora >= de || hora < ate;
}

/** Repasse de uma entrega: base + km acima do incluído, arredondado para 50 centavos, mais os adicionais ligados. */
export function repasseDaEntrega(
  km: number,
  config: ConfigDaRede,
  agora: number,
  chovendo = false
): { centavos: number; adicionais: AdicionalDoRepasse[] } {
  const acima = Math.max(0, km - config.repasseKmIncluido);
  const base = Math.ceil((config.repasseBaseCentavos + acima * config.repassePorKmCentavos) / 50) * 50;
  const adicionais: AdicionalDoRepasse[] = [];
  if (config.noite.ligado && naFaixa(horaSP(agora), config.noite.aPartirDe, config.noite.ate))
    adicionais.push({ tipo: 'noite', centavos: config.noite.centavos });
  if (config.chuva.ligado && chovendo) adicionais.push({ tipo: 'chuva', centavos: config.chuva.centavos });
  return { centavos: base + adicionais.reduce((soma, item) => soma + item.centavos, 0), adicionais };
}

/* ---------- campanhas de frete ---------- */

export type QuemPaga = 'ddq' | 'loja' | 'meio';
export type CampanhaDeFrete = {
  id: string;
  nome: string;
  /** "gratis": zera o frete; "desconto": tira até este valor do frete. */
  tipo: 'gratis' | 'desconto';
  descontoCentavos?: number;
  quemPaga: QuemPaga;
  /** Vazio: todas as lojas. */
  lojas: string[];
  /** AAAA-MM-DD, horário de Brasília, inclusive. */
  de: string;
  ate: string;
  ativa: boolean;
  criadaEm: string;
};

/** A campanha que vale para a loja agora (a de maior desconto, se houver mais de uma). */
export function campanhaQueVale(campanhas: CampanhaDeFrete[], lojaId: string, agora: number) {
  const hoje = new Date(agora - 3 * 3_600_000).toISOString().slice(0, 10);
  const validas = campanhas.filter(
    (item) =>
      item.ativa && item.de <= hoje && hoje <= item.ate && (!item.lojas.length || item.lojas.includes(lojaId))
  );
  const valor = (item: CampanhaDeFrete) => (item.tipo === 'gratis' ? Infinity : (item.descontoCentavos ?? 0));
  return validas.sort((a, b) => valor(b) - valor(a))[0];
}

export type FreteComCampanha = {
  /** Frete que o cliente paga (R$). */
  fee: number;
  campanha?: { id: string; nome: string; descontoCentavos: number; ddqCentavos: number; lojaCentavos: number };
};

/** Aplica a campanha ao frete da loja (R$) e divide o desconto entre quem paga. */
export function aplicarCampanha(fee: number, campanha: CampanhaDeFrete | undefined): FreteComCampanha {
  const feeCentavos = Math.round(fee * 100);
  if (!campanha || feeCentavos <= 0) return { fee };
  const descontoCentavos =
    campanha.tipo === 'gratis' ? feeCentavos : Math.min(feeCentavos, Math.max(0, campanha.descontoCentavos ?? 0));
  if (!descontoCentavos) return { fee };
  const ddqCentavos =
    campanha.quemPaga === 'ddq' ? descontoCentavos : campanha.quemPaga === 'meio' ? Math.floor(descontoCentavos / 2) : 0;
  return {
    fee: (feeCentavos - descontoCentavos) / 100,
    campanha: {
      id: campanha.id,
      nome: campanha.nome,
      descontoCentavos,
      ddqCentavos,
      lojaCentavos: descontoCentavos - ddqCentavos
    }
  };
}

/** Confere a configuração vinda da Central (valores inteiros, dentro de limites razoáveis). */
export function configValida(entrada: unknown, atual: ConfigDaRede = CONFIG_PADRAO): ConfigDaRede | string {
  const e = (entrada && typeof entrada === 'object' ? entrada : {}) as Record<string, unknown>;
  const centavos = (valor: unknown, padrao: number, max = 100_000) =>
    typeof valor === 'number' && Number.isInteger(valor) && valor >= 0 && valor <= max ? valor : padrao;
  const hora = (valor: unknown, padrao: string) =>
    typeof valor === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor) ? valor : padrao;
  const noite = (e.noite ?? {}) as Record<string, unknown>;
  const chuva = (e.chuva ?? {}) as Record<string, unknown>;
  const gorjeta = (e.gorjeta ?? {}) as Record<string, unknown>;
  const km = typeof e.repasseKmIncluido === 'number' && e.repasseKmIncluido >= 0 && e.repasseKmIncluido <= 20
    ? Math.round(e.repasseKmIncluido * 10) / 10
    : atual.repasseKmIncluido;
  const config: ConfigDaRede = {
    repasseBaseCentavos: centavos(e.repasseBaseCentavos, atual.repasseBaseCentavos, 10_000),
    repasseKmIncluido: km,
    repassePorKmCentavos: centavos(e.repassePorKmCentavos, atual.repassePorKmCentavos, 2_000),
    noite: {
      ligado: noite.ligado === true,
      aPartirDe: hora(noite.aPartirDe, atual.noite.aPartirDe),
      ate: hora(noite.ate, atual.noite.ate),
      centavos: centavos(noite.centavos, atual.noite.centavos, 5_000)
    },
    chuva: { ligado: chuva.ligado === true, centavos: centavos(chuva.centavos, atual.chuva.centavos, 5_000) },
    gorjeta: {
      ligada: gorjeta.ligada === true,
      opcoesCentavos: Array.isArray(gorjeta.opcoesCentavos)
        ? gorjeta.opcoesCentavos.filter((item) => typeof item === 'number' && item > 0 && item <= 10_000).slice(0, 4)
        : atual.gorjeta.opcoesCentavos
    }
  };
  if (config.repasseBaseCentavos < 100) return 'O repasse base precisa ser de pelo menos R$ 1,00.';
  if (!config.gorjeta.opcoesCentavos.length) config.gorjeta.opcoesCentavos = CONFIG_PADRAO.gorjeta.opcoesCentavos;
  return config;
}
