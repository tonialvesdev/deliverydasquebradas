import { describe, expect, it } from 'vitest';
import { checkinValendo, codigoLido, novoCheckin, situacaoDoCheckin } from './checkinQr';

const AGORA = Date.parse('2026-12-04T12:00:00Z');
const DIA = 86_400_000;

describe('check-in por QR', () => {
  it('gera 6 números e vence em 7 dias ou 1 mês', () => {
    const semana = novoCheckin('loja', 7, true, AGORA, () => 0.0421);
    expect(semana.codigo).toBe('042100');
    expect(semana.expiraEm).toBe(new Date(AGORA + 7 * DIA).toISOString());
    expect(novoCheckin('loja', 30, true, AGORA).expiraEm).toBe(new Date(AGORA + 30 * DIA).toISOString());
  });

  it('vale só ligado e dentro da validade; avisa 2 dias antes', () => {
    const qr = novoCheckin('loja', 7, true, AGORA);
    expect(checkinValendo(qr, AGORA + DIA)).toBe(true);
    expect(situacaoDoCheckin(qr, AGORA + 5.5 * DIA)).toBe('vencendo');
    expect(situacaoDoCheckin(qr, AGORA + 8 * DIA)).toBe('vencido');
    expect(checkinValendo(qr, AGORA + 8 * DIA)).toBe(false);
    expect(checkinValendo({ ...qr, ligado: false }, AGORA)).toBe(false);
    expect(situacaoDoCheckin(undefined, AGORA)).toBe('desligado');
  });

  it('lê o texto do QR ou os números digitados', () => {
    expect(codigoLido('DDQ-CHECKIN:123456')).toBe('123456');
    expect(codigoLido(' 123 456 ')).toBe('123456');
    expect(codigoLido('12345')).toBe('');
  });
});
