import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import {
  DEFAULT_PAYMENT_METHODS,
  acceptedPayments,
  paymentsSentence,
  type PaymentMethod,
  type StorePaymentMethods
} from '../../utils/formasPagamento';

const LABEL: Record<PaymentMethod, string> = {
  pix: 'Pix',
  card: 'Cartão (crédito e débito)',
  cash: 'Dinheiro'
};

/** Formas de pagamento aceitas: aparecem no cardápio digital e o robô do WhatsApp responde com elas. */
export function AcceptedPaymentsForm() {
  const [methods, setMethods] = useState<StorePaymentMethods | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => setMethods(acceptedPayments(settings)))
      .catch(() => setMethods(DEFAULT_PAYMENT_METHODS));
  }, []);

  if (!methods) return null;

  const change = (changes: Partial<StorePaymentMethods>) => {
    setMethods({ ...methods, ...changes });
    setMessage('');
    setError('');
  };
  const checked = (['pix', 'card', 'cash'] as const).filter((method) => methods[method]);

  const save = async () => {
    if (!checked.length) return setError('Deixe ao menos uma forma de pagamento marcada.');
    setSaving(true);
    try {
      const saved = await api.saveStorefrontSettings({ paymentMethods: methods });
      setMethods(acceptedPayments(saved));
      setMessage('Formas de pagamento salvas. O cardápio e o robô do WhatsApp já usam essa lista.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="store-tool-form accepted-payments">
      <h2>Formas de pagamento aceitas</h2>
      <p className="store-tool-hint">
        Só as marcadas aparecem no cardápio digital. O robô do WhatsApp usa esta lista quando o cliente pergunta como
        pode pagar.
      </p>
      <div className="store-tool-checks">
        {(['pix', 'card', 'cash'] as const).map((method) => (
          <label key={method}>
            <input
              type="checkbox"
              checked={methods[method]}
              onChange={(event) => change({ [method]: event.target.checked })}
            />{' '}
            {LABEL[method]}
          </label>
        ))}
      </div>
      {/* Dentro da grade de campos: mesmo visual dos outros campos do sistema. */}
      <div className="store-tool-grid">
        <label className="is-wide">
          <span>Detalhes (opcional)</span>
          <input
            value={methods.note}
            onChange={(event) => change({ note: event.target.value })}
            maxLength={160}
            placeholder="Ex.: Visa, Master e Elo; aceitamos vale-refeição"
          />
        </label>
      </div>
      {checked.length > 0 && (
        <p className="store-tool-hint">
          O robô vai responder: “Aceitamos: {paymentsSentence({ paymentMethods: methods })}.”
        </p>
      )}
      <div className="store-tool-actions">
        <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Salvando…' : 'Salvar formas de pagamento'}
        </button>
      </div>
      {message && (
        <p className="store-tool-message" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
