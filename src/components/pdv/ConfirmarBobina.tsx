import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getStoredSession } from '../../services/session/store';
import {
  canPrintDirectly,
  loadPrintSettings,
  paperNeedsConfirmation,
  receiptWidthDots
} from '../../utils/thermalPrint';

const dismissKey = (businessId: string) => `maispedido_bobina_depois_${businessId}`;

/**
 * Aviso do PDV no app desktop: a impressora foi achada sozinha e a largura da bobina (58 ou 80 mm) ainda não foi
 * confirmada. Comanda na largura errada sai cortada ou com símbolos; o teste resolve em um minuto.
 */
export function ConfirmarBobina({ businessId }: { businessId: string }) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => {
    try {
      return window.sessionStorage.getItem(dismissKey(businessId)) === '1';
    } catch {
      return false;
    }
  });
  const settings = loadPrintSettings(businessId);
  if (hidden || !canPrintDirectly() || getStoredSession()?.support || !paperNeedsConfirmation(settings)) return null;
  const width = receiptWidthDots(settings) === 384 ? '58 mm' : '80 mm';

  const later = () => {
    try {
      window.sessionStorage.setItem(dismissKey(businessId), '1');
    } catch {
      /* sem armazenamento: some só agora */
    }
    setHidden(true);
  };

  return (
    <div className="plan-banner is-warn pdv-paper-notice" role="status">
      <div>
        <strong>Confirme a largura da bobina da impressora</strong>
        <span>
          As comandas estão saindo na largura de {width}. Se a sua bobina for de outra largura, elas saem cortadas ou
          com símbolos. Imprima a folha de teste e responda duas perguntas.
        </span>
      </div>
      <div className="pdv-paper-actions">
        <button type="button" onClick={() => navigate('/dashboard?tela=impressora&testar=1')}>
          Imprimir o teste
        </button>
        <button type="button" className="is-quiet" onClick={later}>
          Depois
        </button>
      </div>
    </div>
  );
}
