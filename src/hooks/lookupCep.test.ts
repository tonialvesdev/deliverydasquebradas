import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupCep } from './useDeliveryQuote';

afterEach(() => vi.unstubAllGlobals());

describe('busca de CEP', () => {
  it('BrasilAPI fora do ar: usa o ViaCEP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('brasilapi')
          ? new Response('{"message":"Todos os serviços de CEP retornaram erro."}', { status: 500 })
          : new Response(
              JSON.stringify({
                cep: '22710-240',
                logradouro: 'Rua Dom Maurício',
                bairro: 'Curicica',
                localidade: 'Rio de Janeiro',
                uf: 'RJ'
              })
            )
      )
    );
    expect(await lookupCep('22710-240')).toEqual({
      cep: '22710240',
      street: 'Rua Dom Maurício',
      neighborhood: 'Curicica',
      city: 'Rio de Janeiro',
      state: 'RJ'
    });
  });

  it('CEP que não existe nos dois: avisa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('brasilapi') ? new Response('{}', { status: 404 }) : new Response('{"erro":"true"}')
      )
    );
    await expect(lookupCep('00000000')).rejects.toThrow('CEP não encontrado');
  });
});
