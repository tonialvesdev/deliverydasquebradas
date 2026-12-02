import { useEffect, useState } from 'react';
import './chat.css';
import { api } from '../../services/api/client';

/** Mensagens do cliente ainda não lidas, por pedido (id do servidor). Atualiza a cada 10 segundos. */
export function useChatNaoLidas() {
  const [naoLidas, setNaoLidas] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let ativo = true;
    const buscar = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .conversasDoChat()
        .then(({ conversas }) => {
          if (ativo)
            setNaoLidas(
              new Map(conversas.filter((item) => item.naoLidas > 0).map((item) => [item.orderId, item.naoLidas]))
            );
        })
        .catch(() => undefined);
    };
    buscar();
    const timer = window.setInterval(buscar, 10_000);
    return () => {
      ativo = false;
      window.clearInterval(timer);
    };
  }, []);
  return naoLidas;
}
