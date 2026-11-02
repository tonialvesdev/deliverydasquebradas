import { describe, expect, it } from 'vitest';
import { crc16, normalizePixKey, pixPayload } from './pix';

describe('Pix copia e cola', () => {
  it('confere com o exemplo do manual do Banco Central', () => {
    // Exemplo oficial: chave aleatória, sem valor, txid ***.
    const oficial =
      '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913FULANO DE TAL6008BRASILIA62070503***6304';
    expect(pixPayload({ key: '123e4567-e12b-12d1-a456-426655440000', name: 'Fulano de Tal', city: 'Brasília' })).toBe(
      oficial + crc16(oficial)
    );
    expect(crc16('123456789')).toBe('29B1'); // valor de referência do CRC-16/CCITT-FALSE
  });

  it('inclui valor e o número do pedido, sem acentos no nome', () => {
    const codigo = pixPayload({
      key: '+5521988887777',
      name: 'Pizzaria São João',
      city: 'Rio de Janeiro',
      amount: 59.9,
      txid: 'PEDIDO-2051'
    });
    expect(codigo).toContain('540559.90');
    expect(codigo).toContain('5917PIZZARIA SAO JOAO');
    expect(codigo).toContain('6014RIO DE JANEIRO');
    expect(codigo).toContain('62140510PEDIDO2051');
    expect(codigo.slice(-4)).toBe(crc16(codigo.slice(0, -4)));
  });

  it('reconhece e padroniza o tipo da chave', () => {
    expect(normalizePixKey('529.982.247-25')).toEqual({ key: '52998224725', type: 'cpf' });
    expect(normalizePixKey('11.222.333/0001-81')).toEqual({ key: '11222333000181', type: 'cnpj' });
    expect(normalizePixKey(' Loja@Exemplo.com ')).toEqual({ key: 'loja@exemplo.com', type: 'email' });
    expect(normalizePixKey('(21) 98888-7777')).toEqual({ key: '+5521988887777', type: 'phone' });
    expect(normalizePixKey('+55 21 98888-7777')).toEqual({ key: '+5521988887777', type: 'phone' });
    expect(normalizePixKey('123E4567-E12B-12D1-A456-426655440000')).toEqual({
      key: '123e4567-e12b-12d1-a456-426655440000',
      type: 'random'
    });
    expect(normalizePixKey('abc')).toBeNull();
    expect(normalizePixKey('')).toBeNull();
  });
});
