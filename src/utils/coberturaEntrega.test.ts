import { describe, expect, it } from 'vitest';
import type { DeliveryZone } from '../types';
import {
  areaKm2,
  coberturaDoPonto,
  distanciaKm,
  faltaParaMinimo,
  regiaoDoPonto,
  SEM_COBERTURA,
  temCobertura,
  type ConfigCobertura
} from './coberturaEntrega';

const LOJA: [number, number] = [-22.95, -43.4];

const quadrado = (lat: number, lng: number, lado: number): [number, number][] => [
  [lat, lng],
  [lat + lado, lng],
  [lat + lado, lng + lado],
  [lat, lng + lado]
];

const zona = (dados: Partial<DeliveryZone> & Pick<DeliveryZone, 'id'>): DeliveryZone => ({
  name: dados.id,
  center: LOJA,
  radiusKm: 0,
  fee: 5,
  minimumOrder: 0,
  active: true,
  color: '#c8201a',
  ...dados
});

// Bairro grande e, dentro dele, uma rua com taxa própria.
const bairro = zona({ id: 'bairro', fee: 7, points: quadrado(-22.97, -43.42, 0.04) });
const rua = zona({ id: 'rua', fee: 4, points: quadrado(-22.955, -43.405, 0.01) });
const DENTRO_DA_RUA: [number, number] = [-22.95, -43.4];
const SO_NO_BAIRRO: [number, number] = [-22.965, -43.415];

const config = (mudancas: Partial<ConfigCobertura> = {}): ConfigCobertura => ({
  zonas: [bairro, rua],
  loja: LOJA,
  raioKm: 0,
  taxaPadrao: 9,
  minimoLoja: 20,
  ...mudancas
});

describe('cobertura da loja', () => {
  it('mede distância em linha reta', () => {
    // 0,01° de latitude ≈ 1,11 km.
    expect(distanciaKm([-22.95, -43.4], [-22.96, -43.4])).toBeCloseTo(1.11, 1);
  });

  it('calcula a área para desempatar (polígono e círculo)', () => {
    expect(areaKm2(rua)).toBeLessThan(areaKm2(bairro));
    expect(areaKm2(zona({ id: 'c', radiusKm: 1 }))).toBeCloseTo(Math.PI, 5);
  });

  it('região dentro de outra: sem prioridade, vale a menor', () => {
    expect(regiaoDoPonto([bairro, rua], DENTRO_DA_RUA)?.id).toBe('rua');
    expect(regiaoDoPonto([rua, bairro], DENTRO_DA_RUA)?.id).toBe('rua');
    expect(regiaoDoPonto([bairro, rua], SO_NO_BAIRRO)?.id).toBe('bairro');
  });

  it('a prioridade maior vence, mesmo sendo a região maior', () => {
    const prioritario = { ...bairro, priority: 5 };
    expect(regiaoDoPonto([prioritario, rua], DENTRO_DA_RUA)?.id).toBe('bairro');
  });

  it('ignora regiões desligadas', () => {
    expect(regiaoDoPonto([bairro, { ...rua, active: false }], DENTRO_DA_RUA)?.id).toBe('bairro');
  });

  it('região por raio (sem desenho) também conta', () => {
    const circulo = zona({ id: 'circulo', radiusKm: 2, center: LOJA });
    expect(regiaoDoPonto([circulo], [-22.96, -43.4])?.id).toBe('circulo');
    expect(regiaoDoPonto([circulo], [-23.0, -43.4])).toBeUndefined();
  });

  it('dentro de uma região: taxa da região e o maior mínimo (loja ou região)', () => {
    const resultado = coberturaDoPonto(config({ zonas: [bairro, { ...rua, minimumOrder: 30 }] }), DENTRO_DA_RUA);
    expect(resultado).toMatchObject({ atende: true, taxa: 4, minimo: 30 });
  });

  it('fora das regiões e dentro do raio geral: taxa padrão', () => {
    const longe: [number, number] = [-22.99, -43.4]; // ~4,4 km ao sul, fora do bairro
    expect(coberturaDoPonto(config({ raioKm: 5 }), longe)).toMatchObject({
      atende: true,
      taxa: 9,
      minimo: 20
    });
    expect(coberturaDoPonto(config({ raioKm: 5 }), longe)).not.toHaveProperty('zona');
  });

  it('fora das regiões e do raio: explica a distância', () => {
    const muitoLonge: [number, number] = [-23.05, -43.4]; // ~11 km
    const resultado = coberturaDoPonto(config({ raioKm: 5 }), muitoLonge);
    expect(resultado.atende).toBe(false);
    if (!resultado.atende) expect(resultado.motivo).toMatch(/fica a 11,1 km da loja, e ela entrega até 5 km/);
  });

  it('sem raio, só as regiões contam', () => {
    expect(coberturaDoPonto(config(), [-22.99, -43.4])).toEqual({
      atende: false,
      motivo: SEM_COBERTURA,
      distanciaKm: 4.4
    });
  });

  it('só com raio (sem regiões) a loja entrega', () => {
    const soRaio = config({ zonas: [], raioKm: 3 });
    expect(temCobertura(soRaio)).toBe(true);
    expect(coberturaDoPonto(soRaio, [-22.96, -43.4])).toMatchObject({ atende: true, taxa: 9 });
  });

  it('sem região ativa e sem raio, ou sem ponto, não entrega', () => {
    expect(temCobertura(config({ zonas: [{ ...bairro, active: false }] }))).toBe(false);
    expect(coberturaDoPonto(config({ zonas: [] }), DENTRO_DA_RUA)).toEqual({ atende: false, motivo: SEM_COBERTURA });
    expect(coberturaDoPonto(config(), undefined)).toEqual({ atende: false, motivo: SEM_COBERTURA });
  });

  it('raio sem o endereço da loja não vale', () => {
    expect(temCobertura(config({ zonas: [], loja: undefined, raioKm: 5 }))).toBe(false);
  });

  it('pedido mínimo diz quanto falta', () => {
    expect(faltaParaMinimo(25, 35)).toMatch(/^Faltam R\$\s10,00 para o pedido mínimo de R\$\s35,00 neste endereço\.$/);
    expect(faltaParaMinimo(35, 35)).toBe('');
    expect(faltaParaMinimo(10, 0)).toBe('');
  });
});
