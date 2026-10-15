import { useId, useState } from 'react';

const currency = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1.234,56" -> 1234.56 ; "" -> null ; texto sem dígito -> null */
function parse(value: string): number | null {
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  return Number(digits) / 100;
}

function format(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return currency.format(value);
}

type MoneyInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  label: string;
  value: number | null | undefined;
  onValueChange: (value: number | null) => void;
  /** Marca o campo inteiro como inválido (borda de erro também no rótulo). */
  fieldInvalid?: boolean;
};

/**
 * Campo de dinheiro em reais.
 * Digitar "123456" produz R$ 1.234,56. O valor numérico vai num campo oculto com o
 * mesmo `name`, então qualquer formulário que leia `FormData` recebe o número puro.
 */
export function MoneyInput({ label, value, onValueChange, fieldInvalid, name, id, ...props }: MoneyInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [text, setText] = useState(() => format(value));

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const parsed = parse(event.target.value);
    setText(parsed === null ? '' : format(parsed));
    onValueChange(parsed);
  };

  return (
    <label className="field money-field" htmlFor={inputId} data-invalid={fieldInvalid ? 'true' : undefined}>
      <span>{label}</span>
      <span className="money-control">
        <i aria-hidden="true">R$</i>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="0,00"
          value={text}
          onChange={handleChange}
          {...props}
        />
      </span>
      {name && <input type="hidden" name={name} value={value === null || value === undefined ? '' : String(value)} />}
    </label>
  );
}
