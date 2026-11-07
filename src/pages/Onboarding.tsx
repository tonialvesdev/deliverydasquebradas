import { FormEvent, useState } from 'react';
import { getSignupBusinessName, setAfterSignIn } from '../services/session/store';
import { useNavigate } from 'react-router-dom';
import { Button, Field } from '../components/ui';
import { MoneyInput } from '../components/MoneyInput';
import { useAppSession } from '../context/session';

const segments = ['Hamburgueria', 'Pizzaria', 'Açaíteria', 'Hot Dog', 'Pastelaria', 'Lanchonete', 'Doceria', 'Outro'];
const channels = ['iFood', 'WhatsApp', 'Site', 'Instagram', 'Outro'];
const goals = [
  'Vender mais',
  'Aumentar ticket',
  'Conseguir mais clientes',
  'Aumentar recompra',
  'Melhorar anúncios',
  'Aumentar faturamento'
];

type Values = Record<string, string | number | string[]>;

const asText = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const asNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN);
const asMoney = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** Valor para exibição em input numérico: nunca "NaN" na tela. */
const asInput = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? String(value) : '');

type Problem = { field?: string; message?: string };

/** Valida o passo atual antes de avançar. */
function validateStep(step: number, values: Values): Problem {
  const required = (field: string, message: string): Problem => (asText(values[field]) ? {} : { field, message });
  const positive = (field: string, message: string): Problem => (asNumber(values[field]) > 0 ? {} : { field, message });

  switch (step) {
    case 0:
      return required('name', 'Informe o nome do negócio.');
    case 1:
      return required('segment', 'Escolha o segmento do seu delivery.');
    case 2: {
      const city = required('city', 'Informe a cidade.');
      if (city.message) return city;
      return asText(values.state).length === 2
        ? {}
        : { field: 'state', message: 'Use a sigla do estado, com 2 letras (ex.: SP).' };
    }
    case 3:
      return positive('averageTicket', 'Informe o ticket médio em reais.');
    case 4:
      return positive('monthlyRevenue', 'Informe o faturamento mensal em reais.');
    case 5:
      return positive('monthlyOrders', 'Informe quantos pedidos você recebe por mês.');
    case 6:
      // Zero é uma resposta válida aqui: "não invisto em anúncios".
      return asNumber(values.monthlyAdsInvestment) >= 0
        ? {}
        : {
            field: 'monthlyAdsInvestment',
            message: 'Informe o investimento mensal em anúncios. Se não investe, deixe 0,00.'
          };
    case 7:
      return required('mainSalesChannel', 'Escolha o canal principal de vendas.');
    case 8:
      return required('goal', 'Escolha a sua principal meta.');
    default:
      return {};
  }
}

export function Onboarding() {
  const { user } = useAppSession();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>(() => ({ name: getSignupBusinessName(), secondarySalesChannels: [] }));
  const [problem, setProblem] = useState<Problem>({});

  // O guard de rota (RequireAuth) já garante sessão válida antes de renderizar esta tela.
  const update = (key: string, value: string | number | string[]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setProblem({});
  };

  // Vai depois do spread: só acrescenta atributos, nunca sobrescreve id, name ou data-invalid do controle.
  const fieldProps = (field: string) => (problem.field === field ? { 'aria-invalid': true } : {});
  const moneyProps = (field: string) => ({ fieldInvalid: problem.field === field });
  const secondary = values.secondarySalesChannels as string[];
  const screens = [
    <Field
      label="Nome do negócio"
      name="name"
      value={String(values.name || '')}
      onChange={(e) => update('name', e.target.value)}
      {...fieldProps('name')}
      required
    />,
    <label className="field" data-invalid={problem.field === 'segment' ? 'true' : undefined}>
      <span>Segmento</span>
      <select
        name="segment"
        value={String(values.segment || '')}
        onChange={(e) => update('segment', e.target.value)}
        {...fieldProps('segment')}
        required
      >
        <option value="">Selecione</option>
        {segments.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>,
    <div className="inline-fields">
      <Field
        label="Cidade"
        name="city"
        value={String(values.city || '')}
        onChange={(e) => update('city', e.target.value)}
        {...fieldProps('city')}
        required
      />
      <Field
        label="Estado"
        name="state"
        maxLength={2}
        value={String(values.state || '')}
        onChange={(e) => update('state', e.target.value.toUpperCase())}
        {...fieldProps('state')}
        required
      />
    </div>,
    <MoneyInput
      label="Ticket médio (R$)"
      name="averageTicket"
      value={asMoney(values.averageTicket)}
      onValueChange={(value) => update('averageTicket', value ?? Number.NaN)}
      {...moneyProps('averageTicket')}
      required
    />,
    <MoneyInput
      label="Faturamento mensal (R$)"
      name="monthlyRevenue"
      value={asMoney(values.monthlyRevenue)}
      onValueChange={(value) => update('monthlyRevenue', value ?? Number.NaN)}
      {...moneyProps('monthlyRevenue')}
      required
    />,
    <Field
      label="Pedidos aproximados por mês"
      name="monthlyOrders"
      type="number"
      min="1"
      inputMode="numeric"
      value={asInput(values.monthlyOrders)}
      onChange={(e) => update('monthlyOrders', e.target.value === '' ? Number.NaN : Number(e.target.value))}
      {...fieldProps('monthlyOrders')}
      required
    />,
    <MoneyInput
      label="Investimento mensal em anúncios (R$)"
      name="monthlyAdsInvestment"
      value={asMoney(values.monthlyAdsInvestment)}
      onValueChange={(value) => update('monthlyAdsInvestment', value ?? Number.NaN)}
      {...moneyProps('monthlyAdsInvestment')}
      required
    />,
    <div className="choice-set" {...fieldProps('mainSalesChannel')}>
      <span>Canal principal</span>
      {channels.map((item, index) => (
        <label key={item}>
          <input
            type="radio"
            required={index === 0}
            name="main"
            checked={values.mainSalesChannel === item}
            onChange={() => update('mainSalesChannel', item)}
          />
          {item}
        </label>
      ))}
      <span>Outros canais</span>
      {channels
        .filter((item) => item !== values.mainSalesChannel)
        .map((item) => (
          <label key={item}>
            <input
              type="checkbox"
              checked={secondary.includes(item)}
              onChange={() =>
                update(
                  'secondarySalesChannels',
                  secondary.includes(item) ? secondary.filter((value) => value !== item) : [...secondary, item]
                )
              }
            />
            {item}
          </label>
        ))}
    </div>,
    <label className="field">
      <span>Principal objetivo</span>
      <select
        name="goal"
        value={String(values.goal || '')}
        onChange={(e) => update('goal', e.target.value)}
        {...fieldProps('goal')}
        required
      >
        <option value="">Selecione</option>
        {goals.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>
  ];
  const titles = [
    'Qual é o nome do negócio?',
    'Em qual segmento você atua?',
    'Onde o delivery está?',
    'Qual é o ticket médio?',
    'Quanto fatura por mês?',
    'Quantos pedidos recebe?',
    'Investe em anúncios?',
    'Por onde vende?',
    'Qual é a principal meta?'
  ];

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = validateStep(step, values);
    if (found.message) {
      setProblem(found);
      if (found.field) document.querySelector<HTMLElement>(`[name="${found.field}"]`)?.focus();
      return;
    }
    setProblem({});
    if (step < screens.length - 1) return setStep(step + 1);
    // `user` só pode ser nulo se a sessão cair entre dois passos; nesse caso o
    // guard de rota já está redirecionando para o login.
    if (!user) return;
    setAfterSignIn('/dashboard');
    navigate('/processando', { state: { businessId: user.businessId, values } });
  }

  return (
    <main className="onboarding">
      <div className="onboarding-panel">
        <p className="eyebrow">
          DIAGNÓSTICO GRATUITO · {step + 1} DE {screens.length}
        </p>
        <div className="progress">
          <i style={{ width: `${((step + 1) / screens.length) * 100}%` }} />
        </div>
        <h1>{titles[step]}</h1>
        <form onSubmit={submit} noValidate>
          {screens[step]}
          {problem.message && (
            <p className="error field-error" role="alert">
              {problem.message}
            </p>
          )}
          <div className="step-actions">
            {step > 0 && (
              <Button
                type="button"
                secondary
                onClick={() => {
                  setProblem({});
                  setStep(step - 1);
                }}
              >
                Voltar
              </Button>
            )}
            <Button type="submit">{step === screens.length - 1 ? 'Ver meu diagnóstico' : 'Continuar'}</Button>
          </div>
        </form>
      </div>
    </main>
  );
}
