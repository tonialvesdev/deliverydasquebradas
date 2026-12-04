import { describe, expect, it } from 'vitest';
import { repasseCentavos } from './despachoRede';
import {
  aplicarCampanha,
  campanhaQueVale,
  CONFIG_PADRAO,
  configValida,
  naFaixa,
  repasseDaEntrega,
  type CampanhaDeFrete
} from './freteRede';

// 4/12/2026 às 23h em Brasília (2h UTC do dia 5).
const NOITE = Date.parse('2026-12-05T02:00:00Z');
const TARDE = Date.parse('2026-12-04T18:00:00Z');

describe('repasse configurável', () => {
  it('o padrão é igual ao repasse de antes', () => {
    for (const km of [0, 2, 3.4, 7])
      expect(repasseDaEntrega(km, CONFIG_PADRAO, TARDE).centavos).toBe(repasseCentavos(km));
  });

  it('adicionais de noite (faixa que vira o dia) e de chuva só quando ligados', () => {
    expect(naFaixa('23:00', '22:00', '05:00')).toBe(true);
    expect(naFaixa('04:59', '22:00', '05:00')).toBe(true);
    expect(naFaixa('12:00', '22:00', '05:00')).toBe(false);
    const ligado = { ...CONFIG_PADRAO, noite: { ...CONFIG_PADRAO.noite, ligado: true }, chuva: { ligado: true, centavos: 300 } };
    expect(repasseDaEntrega(2, ligado, NOITE, true)).toEqual({
      centavos: 600 + 200 + 300,
      adicionais: [
        { tipo: 'noite', centavos: 200 },
        { tipo: 'chuva', centavos: 300 }
      ]
    });
    expect(repasseDaEntrega(2, ligado, TARDE, false).centavos).toBe(600);
  });

  it('confere o que vem da Central', () => {
    expect(configValida({ repasseBaseCentavos: 50 })).toMatch(/pelo menos/);
    expect(configValida({ repasseBaseCentavos: 700, noite: { ligado: true, aPartirDe: '25:00' } })).toMatchObject({
      repasseBaseCentavos: 700,
      noite: { ligado: true, aPartirDe: '22:00' }
    });
  });
});

describe('campanhas de frete', () => {
  const campanha = (extra: Partial<CampanhaDeFrete>): CampanhaDeFrete => ({
    id: 'c',
    nome: 'Frete grátis',
    tipo: 'gratis',
    quemPaga: 'ddq',
    lojas: [],
    de: '2026-12-01',
    ate: '2026-12-31',
    ativa: true,
    criadaEm: '',
    ...extra
  });

  it('vale no período, para as lojas escolhidas; a de maior desconto ganha', () => {
    const lista = [
      campanha({ id: 'a', tipo: 'desconto', descontoCentavos: 300 }),
      campanha({ id: 'b', lojas: ['outra'] }),
      campanha({ id: 'c', ativa: false }),
      campanha({ id: 'd', de: '2027-01-01', ate: '2027-01-31' })
    ];
    expect(campanhaQueVale(lista, 'loja', TARDE)?.id).toBe('a');
    expect(campanhaQueVale(lista, 'outra', TARDE)?.id).toBe('b');
  });

  it('divide o desconto entre quem paga; frete zero não usa campanha', () => {
    expect(aplicarCampanha(8, campanha({ quemPaga: 'meio' }))).toEqual({
      fee: 0,
      campanha: { id: 'c', nome: 'Frete grátis', descontoCentavos: 800, ddqCentavos: 400, lojaCentavos: 400 }
    });
    expect(aplicarCampanha(8, campanha({ tipo: 'desconto', descontoCentavos: 300, quemPaga: 'loja' }))).toMatchObject({
      fee: 5,
      campanha: { ddqCentavos: 0, lojaCentavos: 300 }
    });
    expect(aplicarCampanha(0, campanha({}))).toEqual({ fee: 0 });
  });
});
