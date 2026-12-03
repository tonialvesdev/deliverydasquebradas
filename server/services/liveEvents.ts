import { EventEmitter } from 'node:events';

/**
 * Avisos em tempo real para o painel (PDV e notificações).
 *
 * O servidor só diz "algo mudou"; quem recebe busca os dados que lhe interessam.
 * Assim o canal fica minúsculo e a fonte da verdade continua sendo o banco.
 */
export type LiveEvent = 'orders' | 'whatsapp';

const bus = new EventEmitter();
// Um painel aberto = um ouvinte; não há razão para o limite padrão de 10.
bus.setMaxListeners(0);

const QUALQUER_LOJA = Symbol('qualquer-loja');

/** Ouve os avisos de todas as lojas (serviços do servidor, como a chamada automática do entregador da rede). */
export function onAnyLiveEvent(listener: (businessId: string, event: LiveEvent) => void) {
  bus.on(QUALQUER_LOJA, listener);
  return () => {
    bus.off(QUALQUER_LOJA, listener);
  };
}

/** Avisa os painéis abertos do estabelecimento. Nunca lança: um aviso perdido não pode derrubar a gravação. */
export function publishLiveEvent(businessId: string, event: LiveEvent) {
  if (!businessId) return;
  try {
    bus.emit(businessId, event);
    bus.emit(QUALQUER_LOJA, businessId, event);
  } catch {
    /* ouvinte com defeito não impede os demais nem a requisição que gravou */
  }
}

/** Escuta os avisos de um estabelecimento. Devolve a função que cancela a escuta. */
export function subscribeLiveEvents(businessId: string, listener: (event: LiveEvent) => void) {
  bus.on(businessId, listener);
  return () => {
    bus.off(businessId, listener);
  };
}

/** Quantos painéis estão ouvindo (diagnóstico e testes). */
export function liveListenerCount(businessId: string) {
  return bus.listenerCount(businessId);
}
