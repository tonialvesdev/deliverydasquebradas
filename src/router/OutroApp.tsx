import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { lazyNamed } from '../utils/lazyNamed';

const CourierPage = lazyNamed(() => import('../pages/CourierPage'), 'CourierPage');
const MARCA = 'ddq-outro-app';

/**
 * A Central (/central) e o app do entregador (/entregador) são pacotes separados: chegar neles por dentro do gestor
 * (um link, o login) precisa recarregar a página para o servidor entregar o pacote certo. Se o servidor devolver o
 * gestor de novo (configuração antiga), mostra um link em vez de recarregar sem parar.
 */
export function OutroApp({ destino }: { destino?: string }) {
  const { pathname, search } = useLocation();
  const alvo = destino ?? `${pathname}${search}`;
  const [preso, setPreso] = useState(false);
  useEffect(() => {
    try {
      const anterior = window.sessionStorage.getItem(MARCA);
      if (anterior && anterior.startsWith(`${alvo}|`) && Date.now() - Number(anterior.split('|')[1]) < 5000)
        return setPreso(true);
      window.sessionStorage.setItem(MARCA, `${alvo}|${Date.now()}`);
    } catch {
      /* sem armazenamento: recarrega mesmo assim */
    }
    window.location.replace(alvo);
  }, [alvo]);
  if (!preso) return null;
  return (
    <p style={{ padding: 24, textAlign: 'center' }}>
      <a href={alvo}>Abrir {alvo.startsWith('/central') ? 'a Central DDQ' : 'o app do entregador'}</a>
    </p>
  );
}

/** /entregador/<código longo> é o link do motoboy de uma loja; endereços curtos são do app do entregador da rede. */
export function EntregadorOuMotoboy() {
  const { token = '' } = useParams();
  return /^[A-Za-z0-9_-]{20,64}$/.test(token) ? <CourierPage /> : <OutroApp />;
}
