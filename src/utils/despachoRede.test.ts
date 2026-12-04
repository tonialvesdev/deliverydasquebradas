import { describe, expect, it } from 'vitest';
import { elegiveis, exigeCodigo, gerarCodigo, repasseCentavos, resumoDeGanhos, type PresencaRede } from './despachoRede';

const loja = { latitude: -23.55, longitude: -46.63 };
const agora = Date.parse('2026-12-03T15:00:00Z');
const recente = new Date(agora - 30_000).toISOString();
// ~1,1 km por 0,01 grau de latitude.
const presenca = (id: string, dLat: number, extra: Partial<PresencaRede> = {}): PresencaRede => ({
  id,
  online: true,
  latitude: loja.latitude + dLat,
  longitude: loja.longitude,
  em: recente,
  ...extra
});

describe('quem recebe a oferta', () => {
  const entregadores = [
    { id: 'perto', situacao: 'aprovado', veiculo: 'moto' as const },
    { id: 'longe', situacao: 'aprovado', veiculo: 'moto' as const },
    { id: 'bike', situacao: 'aprovado', veiculo: 'bike' as const },
    { id: 'analise', situacao: 'em_analise', veiculo: 'moto' as const },
    { id: 'offline', situacao: 'aprovado', veiculo: 'moto' as const },
    { id: 'velho', situacao: 'aprovado', veiculo: 'moto' as const },
    { id: 'fora', situacao: 'aprovado', veiculo: 'moto' as const },
    { id: 'ocupado', situacao: 'aprovado', veiculo: 'moto' as const }
  ];
  const presencas = [
    presenca('perto', 0.005),
    presenca('longe', 0.03),
    presenca('bike', 0.001),
    presenca('analise', 0.001),
    presenca('offline', 0.001, { online: false }),
    presenca('velho', 0.001, { em: new Date(agora - 3 * 60_000).toISOString() }),
    presenca('fora', 0.06),
    presenca('ocupado', 0.001)
  ];

  it('só aprovados, online, livres, com posição recente e perto; o mais rápido primeiro', () => {
    const lista = elegiveis(entregadores, presencas, new Set(['ocupado']), loja, 3, agora);
    expect(lista.map((item) => item.id)).toEqual(['bike', 'perto', 'longe']);
  });

  it('bicicleta não leva longe; quem já recusou não recebe de novo', () => {
    const lista = elegiveis(entregadores, presencas, new Set(), loja, 6, agora, new Set(['perto']));
    expect(lista.map((item) => item.id)).toEqual(['ocupado', 'longe']);
  });
});

describe('repasse, código e ganhos', () => {
  it('repasse: base até 2 km, depois por km, de 50 em 50 centavos', () => {
    expect(repasseCentavos(1)).toBe(600);
    expect(repasseCentavos(2)).toBe(600);
    expect(repasseCentavos(3)).toBe(750);
    expect(repasseCentavos(3.1)).toBe(800);
  });

  it('código só quando o pedido foi pago pelo app', () => {
    expect(exigeCodigo({ pixOnline: true })).toBe(true);
    expect(exigeCodigo({ onlinePayment: { status: 'paid' } })).toBe(true);
    expect(exigeCodigo({})).toBe(false);
    // Pago na entrega, mas de R$ 100 ou mais: pede o código também.
    expect(exigeCodigo({ total: 99.9 })).toBe(false);
    expect(exigeCodigo({ total: 100 })).toBe(true);
    expect(gerarCodigo(() => 0.0042)).toBe('0042');
  });

  it('ganhos de hoje e dos últimos 7 dias pelo horário de Brasília', () => {
    const resumo = resumoDeGanhos(
      [
        { entregueEm: '2026-12-03T14:00:00Z', repasseCentavos: 700 },
        // 01:00 UTC do dia 3 ainda é dia 2 em Brasília.
        { entregueEm: '2026-12-03T01:00:00Z', repasseCentavos: 600 },
        { entregueEm: '2026-11-20T14:00:00Z', repasseCentavos: 900 },
        { repasseCentavos: 500 }
      ],
      new Date(agora)
    );
    expect(resumo).toEqual({ hoje: { entregas: 1, centavos: 700 }, semana: { entregas: 2, centavos: 1300 } });
  });
});
