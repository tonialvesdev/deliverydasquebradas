import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api/client';
import type { StorefrontCustomerAddress } from '../types';

export type DeliveryQuoteState =
  | { status: 'idle'; fee: null; message: '' }
  | { status: 'loading'; fee: null; message: '' }
  | { status: 'ready'; fee: number; message: '' }
  | { status: 'error'; fee: null; message: string };

const IDLE: DeliveryQuoteState = { status: 'idle', fee: null, message: '' };
/** Espera o cliente parar de digitar antes de consultar. */
const DEBOUNCE_MS = 700;

/** Endereço com CEP, rua, número, cidade e UF: o mínimo para localizar no mapa. */
export function completeAddress(
  address: Omit<StorefrontCustomerAddress, 'latitude' | 'longitude'>
): StorefrontCustomerAddress | null {
  const cep = address.cep.replace(/\D/g, '');
  const filled = {
    ...address,
    cep,
    street: address.street.trim(),
    number: address.number.trim(),
    city: address.city.trim(),
    state: address.state.trim().toUpperCase(),
    neighborhood: address.neighborhood.trim(),
    complement: address.complement.trim()
  };
  return cep.length === 8 && filled.street && filled.number && filled.city && filled.state.length === 2 ? filled : null;
}

/**
 * Calcula a taxa de entrega sozinho assim que o endereço fica completo, e de novo
 * quando o endereço ou o valor dos itens muda (o pedido mínimo depende dele).
 * Respostas atrasadas de um endereço antigo são descartadas.
 */
export function useDeliveryQuote({
  slug,
  address,
  subtotal,
  enabled
}: {
  slug: string;
  address: StorefrontCustomerAddress | null;
  subtotal: number;
  enabled: boolean;
}) {
  const [state, setState] = useState<DeliveryQuoteState>(IDLE);
  const latest = useRef(0);
  // O complemento não muda a taxa: fica fora da chave para não recalcular à toa.
  const key = address
    ? [address.cep, address.street, address.number, address.neighborhood, address.city, address.state].join('|')
    : '';

  useEffect(() => {
    const request = ++latest.current;
    if (!enabled || !slug || !address) {
      setState(IDLE);
      return;
    }
    setState({ status: 'loading', fee: null, message: '' });
    const timer = window.setTimeout(() => {
      api
        .storefrontQuote(slug, { fulfillment: 'delivery', subtotal, address })
        .then((quote) => {
          if (request === latest.current) setState({ status: 'ready', fee: quote.fee, message: '' });
        })
        .catch((error) => {
          if (request === latest.current)
            setState({
              status: 'error',
              fee: null,
              message: error instanceof Error ? error.message : 'Não foi possível calcular a entrega.'
            });
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // `address` entra pela chave: o objeto em si é novo a cada renderização.
  }, [enabled, slug, key, subtotal]);

  return state;
}

export type CepResult = { cep: string; street: string; neighborhood: string; city: string; state: string };

/**
 * Endereço do CEP. Tenta a BrasilAPI e, se ela falhar ou não achar, o ViaCEP (um dos dois costuma estar fora do ar
 * em algum momento). Lança erro com mensagem para o usuário.
 */
export async function lookupCep(cep: string): Promise<CepResult> {
  const digits = cep.replace(/\D/g, '');
  const vazio = (valor?: string) => valor || '';
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${digits}`);
    if (response.ok) {
      const result = (await response.json()) as Partial<CepResult>;
      if (result.city)
        return {
          cep: result.cep || digits,
          street: vazio(result.street),
          neighborhood: vazio(result.neighborhood),
          city: vazio(result.city),
          state: vazio(result.state)
        };
    }
  } catch {
    /* tenta o ViaCEP */
  }
  let viaCep: Response;
  try {
    viaCep = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
  } catch {
    throw new Error('Não foi possível consultar o CEP agora. Preencha o endereço.');
  }
  const result = (await viaCep.json().catch(() => ({ erro: true }))) as {
    erro?: boolean | string;
    cep?: string;
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
  };
  if (!viaCep.ok || result.erro || !result.localidade)
    throw new Error('CEP não encontrado. Confira os números ou preencha o endereço.');
  return {
    cep: (result.cep || digits).replace(/\D/g, ''),
    street: vazio(result.logradouro),
    neighborhood: vazio(result.bairro),
    city: vazio(result.localidade),
    state: vazio(result.uf)
  };
}

/**
 * Busca o CEP sozinho quando ele chega a 8 números. O CEP que já vinha preenchido
 * (rascunho, edição de pedido) não é buscado de novo, para não apagar o endereço digitado.
 */
export function useAutoCep(cep: string, onFound: (result: CepResult) => void, onError: (message: string) => void) {
  const [loading, setLoading] = useState(false);
  const digits = cep.replace(/\D/g, '');
  const initial = useRef(digits);
  const callbacks = useRef({ onFound, onError });
  callbacks.current = { onFound, onError };

  useEffect(() => {
    if (digits !== initial.current) initial.current = '';
    if (digits.length !== 8 || initial.current) return;
    let active = true;
    setLoading(true);
    lookupCep(digits)
      .then((result) => {
        if (active) callbacks.current.onFound(result);
      })
      .catch((error) => {
        if (active)
          callbacks.current.onError(error instanceof Error ? error.message : 'Não foi possível consultar o CEP.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [digits]);

  return loading;
}
