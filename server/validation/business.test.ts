import { describe, expect, it } from 'vitest';
import { validateBusinessUpdate } from './business';

describe('validação da atualização do estabelecimento', () => {
  it('aceita um campo de texto válido e remove espaços das pontas', () => {
    const resultado = validateBusinessUpdate({ city: '  Osasco  ' });
    expect(resultado.message).toBeUndefined();
    expect(resultado.value).toEqual({ city: 'Osasco' });
  });

  it('aceita número positivo, inclusive com decimais', () => {
    const resultado = validateBusinessUpdate({ averageTicket: 52.3, monthlyOrders: 820 });
    expect(resultado.value).toEqual({ averageTicket: 52.3, monthlyOrders: 820 });
  });

  it('aceita zero em investimento de anúncios', () => {
    expect(validateBusinessUpdate({ monthlyAdsInvestment: 0 }).value).toEqual({ monthlyAdsInvestment: 0 });
  });

  it('recusa corpo que não é objeto', () => {
    for (const entrada of [null, undefined, 'texto', 42, [], true]) {
      const resultado = validateBusinessUpdate(entrada);
      expect(resultado.value).toBeUndefined();
      expect(resultado.message).toBe('Dados do estabelecimento inválidos.');
    }
  });

  it('recusa número negativo e valor que não é número', () => {
    expect(validateBusinessUpdate({ averageTicket: -1 }).message).toBe(
      'Campo averageTicket deve ser um número positivo.'
    );
    expect(validateBusinessUpdate({ monthlyRevenue: '38000' }).message).toBe(
      'Campo monthlyRevenue deve ser um número positivo.'
    );
    expect(validateBusinessUpdate({ monthlyOrders: Number.NaN }).message).toBe(
      'Campo monthlyOrders deve ser um número positivo.'
    );
    expect(validateBusinessUpdate({ monthlyAdsInvestment: Infinity }).message).toBe(
      'Campo monthlyAdsInvestment deve ser um número positivo.'
    );
  });

  it('recusa texto que não é texto e texto longo demais', () => {
    expect(validateBusinessUpdate({ name: 123 }).message).toBe('Campo name inválido.');
    expect(validateBusinessUpdate({ description: 'x'.repeat(161) }).message).toBe('Campo description inválido.');
    expect(validateBusinessUpdate({ goal: 'x'.repeat(160) }).message).toBeUndefined();
  });

  it('valida a lista de canais secundários', () => {
    expect(validateBusinessUpdate({ secondarySalesChannels: ['iFood', 'Site'] }).value).toEqual({
      secondarySalesChannels: ['iFood', 'Site']
    });
    expect(validateBusinessUpdate({ secondarySalesChannels: 'iFood' }).message).toBe('Canais secundários inválidos.');
    expect(validateBusinessUpdate({ secondarySalesChannels: [1, 2] }).message).toBe('Canais secundários inválidos.');

    const muitos = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    expect(validateBusinessUpdate({ secondarySalesChannels: muitos }).value?.secondarySalesChannels).toHaveLength(5);
  });

  it('ignora campos que o cliente não pode alterar', () => {
    const resultado = validateBusinessUpdate({
      city: 'Osasco',
      id: 'outro-id',
      userId: 'outro-usuario',
      createdAt: '1999-01-01T00:00:00.000Z',
      updatedAt: '1999-01-01T00:00:00.000Z'
    });

    expect(resultado.value).toEqual({ city: 'Osasco' });
  });

  it('recusa campos de texto com valor indefinido explícito', () => {
    expect(validateBusinessUpdate({ name: undefined }).message).toBe('Campo name inválido.');
  });
});
