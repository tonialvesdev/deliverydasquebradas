import { useState } from 'react';
import { Button, Card, Field } from '../../components/ui';
import { MoneyInput } from '../../components/MoneyInput';
import type { Business, CoherenceIssue } from '../../types';

type EditValues = {
  averageTicket: number | null;
  monthlyRevenue: number | null;
  monthlyOrders: string;
  monthlyAdsInvestment: number | null;
};

const initialEditValues = (business: Business): EditValues => ({
  averageTicket: business.averageTicket,
  monthlyRevenue: business.monthlyRevenue,
  monthlyOrders: String(business.monthlyOrders ?? ''),
  monthlyAdsInvestment: business.monthlyAdsInvestment
});

/** Formulário de atualização: valores controlados, com validação antes de enviar. */
export function EditForm({
  business,
  issues,
  saving,
  onCancel,
  onSubmit
}: {
  business: Business;
  issues: CoherenceIssue[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (payload: Partial<Business>) => void;
}) {
  const [values, setValues] = useState<EditValues>(() => initialEditValues(business));
  const [problem, setProblem] = useState('');
  // Campos que o diagnóstico apontou como incoerentes ficam destacados aqui.
  const marcado = (campo: string) => issues.some((problema) => problema.field === campo);
  const update = (key: keyof EditValues, value: number | null | string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setProblem('');
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const orders = Number(values.monthlyOrders);
    if (values.averageTicket === null || values.averageTicket <= 0)
      return setProblem('Informe o ticket médio em reais.');
    if (values.monthlyRevenue === null || values.monthlyRevenue <= 0)
      return setProblem('Informe o faturamento mensal em reais.');
    if (!Number.isFinite(orders) || orders <= 0) return setProblem('Informe quantos pedidos você recebe por mês.');
    if (values.monthlyAdsInvestment === null || values.monthlyAdsInvestment < 0)
      return setProblem('Informe o investimento em anúncios. Se não investe, deixe 0,00.');

    onSubmit({
      averageTicket: values.averageTicket,
      monthlyRevenue: values.monthlyRevenue,
      monthlyOrders: orders,
      monthlyAdsInvestment: values.monthlyAdsInvestment
    });
  };

  return (
    <Card className="edit">
      <h2>Atualize os dados do delivery</h2>
      {issues.length > 0 && (
        <p className="edit-hint">
          Os campos destacados não fecham com as outras informações. Ajuste e o diagnóstico é recalculado na hora.
        </p>
      )}
      <form onSubmit={submit} noValidate>
        <MoneyInput
          label="Ticket médio"
          value={values.averageTicket}
          onValueChange={(value) => update('averageTicket', value)}
          fieldInvalid={marcado('averageTicket')}
        />
        <MoneyInput
          label="Faturamento mensal"
          value={values.monthlyRevenue}
          onValueChange={(value) => update('monthlyRevenue', value)}
          fieldInvalid={marcado('monthlyRevenue')}
        />
        <Field
          label="Pedidos por mês"
          type="number"
          min="1"
          inputMode="numeric"
          value={values.monthlyOrders}
          onChange={(event) => update('monthlyOrders', event.target.value)}
        />
        <MoneyInput
          label="Anúncios mensais"
          value={values.monthlyAdsInvestment}
          onValueChange={(value) => update('monthlyAdsInvestment', value)}
          fieldInvalid={marcado('monthlyAdsInvestment')}
        />
        <div className="edit-line">
          <Button disabled={saving}>{saving ? 'Salvando...' : 'Salvar e recalcular'}</Button>
          <button type="button" className="edit-cancel" onClick={onCancel}>
            Cancelar
          </button>
        </div>
        {problem && (
          <p className="error field-error edit-line" role="alert">
            {problem}
          </p>
        )}
      </form>
    </Card>
  );
}
