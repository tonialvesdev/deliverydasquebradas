import { useState, type FormEvent } from 'react';
import { securityApi } from '../../services/api/security';

const CONFIRMATION = 'EXCLUIR';

/**
 * LGPD na ficha do cliente: exportar tudo o que a loja guarda sobre ele (para entregar
 * ao titular) e excluir/anonimizar os dados pessoais. Os pedidos ficam nos relatórios,
 * no caixa e nas notas fiscais, sem nome, telefone nem endereço.
 */
export function CustomerPrivacy({
  customerId,
  onRemoved
}: {
  customerId: string;
  onRemoved: (message: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'' | 'export' | 'remove'>('');
  const [feedback, setFeedback] = useState('');

  const exportData = async () => {
    setBusy('export');
    setFeedback('');
    try {
      const name = await securityApi.exportCustomer(customerId);
      setFeedback(`Arquivo ${name} baixado. Entregue ao cliente por um canal seguro.`);
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível exportar.');
    } finally {
      setBusy('');
    }
  };

  const remove = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password') ?? '');
    setBusy('remove');
    setFeedback('');
    try {
      const result = await securityApi.anonymizeCustomer(customerId, password, typed);
      onRemoved(result.message);
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível excluir os dados.');
      setBusy('');
    }
  };

  return (
    <section className="crm-privacy" aria-label="Privacidade (LGPD)">
      <h3>Privacidade (LGPD)</h3>
      <p>
        O cliente pode pedir uma cópia dos dados dele ou que sejam apagados. Cada pedido atendido fica registrado em
        Conta → Segurança.
      </p>
      {!confirming && (
        <div className="crm-privacy-actions">
          <button type="button" disabled={busy !== ''} onClick={() => void exportData()}>
            {busy === 'export' ? 'Gerando…' : 'Exportar dados'}
          </button>
          <button
            type="button"
            className="is-danger"
            disabled={busy !== ''}
            onClick={() => {
              setConfirming(true);
              setFeedback('');
            }}
          >
            Excluir dados
          </button>
        </div>
      )}
      {confirming && (
        <form className="crm-privacy-confirm" onSubmit={remove}>
          <strong>Excluir os dados pessoais deste cliente?</strong>
          <ul>
            <li>
              Apaga o cadastro, as etiquetas, as anotações, os checkouts abandonados, os leads e as conversas do
              WhatsApp.
            </li>
            <li>
              Nos pedidos, o nome vira “Cliente removido” e saem telefone, endereço, observações e comentários das
              avaliações.
            </li>
            <li>Valores, pedidos com NFC-e e o caixa continuam, anonimizados, como a lei exige.</li>
            <li>
              <b>Não dá para desfazer.</b> Se precisar entregar uma cópia ao cliente, exporte antes.
            </li>
          </ul>
          <label>
            <span>Digite {CONFIRMATION} para confirmar</span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoFocus
              aria-label={`Digite ${CONFIRMATION} para confirmar`}
            />
          </label>
          <label>
            <span>Sua senha</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <div className="crm-privacy-actions">
            <button
              type="submit"
              className="is-danger"
              disabled={busy !== '' || typed.trim().toUpperCase() !== CONFIRMATION}
            >
              {busy === 'remove' ? 'Excluindo…' : 'Excluir definitivamente'}
            </button>
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => {
                setConfirming(false);
                setTyped('');
                setFeedback('');
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
      {feedback && (
        <small className="crm-privacy-feedback" role="status">
          {feedback}
        </small>
      )}
    </section>
  );
}
