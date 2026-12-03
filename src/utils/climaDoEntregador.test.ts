import { describe, expect, it } from 'vitest';
import { eNoite, noitePeloRelogio, rotuloDoClima, tipoDoCodigo } from './climaDoEntregador';

describe('tempo e período do dia do entregador', () => {
  it('códigos do tempo viram os tipos do mapa', () => {
    expect(tipoDoCodigo(0)).toBe('sol');
    expect(tipoDoCodigo(2)).toBe('nublado');
    expect(tipoDoCodigo(45)).toBe('neblina');
    expect(tipoDoCodigo(61)).toBe('chuva');
    expect(tipoDoCodigo(81)).toBe('chuva');
    expect(tipoDoCodigo(95)).toBe('tempestade');
  });

  it('rótulo: chuva avisa para ir com cuidado; à noite o sol vira lua', () => {
    expect(rotuloDoClima({ tipo: 'chuva', temperatura: 21.6, eDia: true })).toBe('🌧️ Chuva agora: vá com cuidado · 22°');
    expect(rotuloDoClima({ tipo: 'sol', eDia: false })).toBe('🌙 Céu limpo');
  });

  it('noite: escolha do entregador, depois o sol, depois o relógio de Brasília', () => {
    const tarde = new Date('2026-12-03T17:00:00Z'); // 14h em Brasília
    const madrugada = new Date('2026-12-03T06:00:00Z'); // 3h em Brasília
    expect(noitePeloRelogio(tarde)).toBe(false);
    expect(noitePeloRelogio(madrugada)).toBe(true);
    expect(eNoite('noite', { tipo: 'sol', eDia: true }, tarde)).toBe(true);
    expect(eNoite('auto', { tipo: 'sol', eDia: false }, tarde)).toBe(true);
    expect(eNoite('auto', null, madrugada)).toBe(true);
    expect(eNoite('dia', null, madrugada)).toBe(false);
  });
});
