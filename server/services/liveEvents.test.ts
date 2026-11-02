import { describe, expect, it } from 'vitest';
import { liveListenerCount, publishLiveEvent, subscribeLiveEvents } from './liveEvents';

describe('avisos em tempo real', () => {
  it('entrega o aviso só ao estabelecimento certo', () => {
    const recebidos: string[] = [];
    const cancelarA = subscribeLiveEvents('loja-a', (evento) => recebidos.push(`a:${evento}`));
    const cancelarB = subscribeLiveEvents('loja-b', (evento) => recebidos.push(`b:${evento}`));

    publishLiveEvent('loja-a', 'orders');
    publishLiveEvent('loja-b', 'whatsapp');

    expect(recebidos).toEqual(['a:orders', 'b:whatsapp']);
    cancelarA();
    cancelarB();
  });

  it('para de entregar depois de cancelar e não acumula ouvintes', () => {
    let chamadas = 0;
    const cancelar = subscribeLiveEvents('loja-c', () => {
      chamadas += 1;
    });
    expect(liveListenerCount('loja-c')).toBe(1);

    cancelar();
    publishLiveEvent('loja-c', 'orders');

    expect(chamadas).toBe(0);
    expect(liveListenerCount('loja-c')).toBe(0);
  });

  it('um ouvinte com defeito não impede a gravação nem os outros avisos', () => {
    const cancelar = subscribeLiveEvents('loja-d', () => {
      throw new Error('defeito');
    });
    expect(() => publishLiveEvent('loja-d', 'orders')).not.toThrow();
    cancelar();
  });

  it('ignora aviso sem estabelecimento', () => {
    expect(() => publishLiveEvent('', 'orders')).not.toThrow();
  });
});
