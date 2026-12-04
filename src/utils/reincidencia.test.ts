import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { ocorrenciasNaPorta, regraDaPorta } from './reincidencia';

const AGORA = Date.parse('2026-12-04T12:00:00Z');
const ausente = (fotoEm: string, telefone = '(21) 99999-0000') =>
  ({ id: fotoEm, customerPhone: telefone, clienteAusente: { esperouDesde: fotoEm, fotoEm } }) as StorefrontOrder;

describe('reincidência na porta', () => {
  it('conta recusas e ausências dos últimos 60 dias pelo telefone', () => {
    const pedidos = [
      ausente('2026-12-01T12:00:00Z'),
      ausente('2026-11-10T12:00:00Z', '5521999990000'),
      ausente('2026-09-01T12:00:00Z'),
      ausente('2026-12-02T12:00:00Z', '21988880000'),
      { id: 'ok', customerPhone: '21999990000' } as StorefrontOrder
    ];
    expect(ocorrenciasNaPorta(pedidos, '21 99999-0000', AGORA)).toBe(2);
  });

  it('aviso na 2ª, só Pix a partir da 3ª', () => {
    expect(regraDaPorta(1)).toEqual({ aviso: false, soPix: false });
    expect(regraDaPorta(2)).toEqual({ aviso: true, soPix: false });
    expect(regraDaPorta(3)).toEqual({ aviso: true, soPix: true });
  });
});
