import { useEffect, useState } from 'react';
import { securityApi } from '../../services/api/security';

const OPTIONS = [
  [30, '30 dias'],
  [90, '90 dias'],
  [180, '6 meses (recomendado)'],
  [365, '1 ano']
] as const;

/** Tempo de guarda dos dados pessoais (LGPD): quanto tempo as conversas ficam no sistema. */
export function RetentionSettings() {
  const [days, setDays] = useState<number | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    securityApi
      .retentionSettings()
      .then((value) => setDays(value.conversationDays))
      .catch((reason) => setFeedback(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  const save = async (next: number) => {
    const previous = days;
    setDays(next);
    setFeedback('');
    try {
      await securityApi.saveRetentionSettings(next);
      setFeedback(
        'Prazo salvo. As conversas mais antigas que ele serão apagadas na próxima limpeza, sem como desfazer.'
      );
    } catch (reason) {
      setDays(previous);
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    }
  };

  return (
    <div className="settings-page">
      <header>
        <h2>Privacidade (LGPD)</h2>
        <p>Por quanto tempo o sistema guarda os dados pessoais dos seus clientes.</p>
      </header>
      <div className="settings-row">
        <span>Conversas do WhatsApp</span>
        <div className="settings-value">
          <select
            aria-label="Tempo de guarda das conversas"
            value={days ?? ''}
            disabled={days === null}
            onChange={(event) => void save(Number(event.target.value))}
          >
            {OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <small>Depois desse prazo, as mensagens são apagadas sozinhas.</small>
        </div>
      </div>
      <div className="settings-row">
        <span>CPF digitado na conversa</span>
        <div className="settings-value">
          <strong>24 horas</strong>
          <small>Depois disso, o número fica escondido na mensagem.</small>
        </div>
      </div>
      <div className="settings-row">
        <span>Rascunhos de pedido</span>
        <div className="settings-value">
          <strong>24 horas</strong>
          <small>Pedidos que o cliente começou no WhatsApp e não confirmou.</small>
        </div>
      </div>
      <div className="settings-row">
        <span>Checkouts abandonados</span>
        <div className="settings-value">
          <strong>90 dias</strong>
          <small>Os que aparecem no recuperador de vendas.</small>
        </div>
      </div>
      <div className="settings-row">
        <span>Pedidos e notas fiscais</span>
        <div className="settings-value">
          <strong>Não são apagados por tempo</strong>
          <small>
            São registros financeiros e fiscais. Se o cliente pedir a exclusão, os dados dele são retirados pela ficha
            do CRM, e os valores continuam nos relatórios.
          </small>
        </div>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}
