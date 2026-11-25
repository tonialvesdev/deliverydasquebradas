import { useEffect, useRef, useState, type FormEvent } from 'react';
import { defaultPizzaConfig } from '../../utils/pizza';
import { newId, type EditableCategory } from './menuEditor';
import { DEFAULT_SCHEDULE, ScheduleFields, scheduleReady } from './ScheduleFields';

type Availability = 'available' | 'paused' | 'custom';

type Props = {
  /** Categoria em edição, ou uma nova (sem nome). */
  category: EditableCategory;
  isNew: boolean;
  onSave: (category: EditableCategory) => string | null;
  onClose: () => void;
};

const OPTIONS: { value: Availability; title: string; text: string }[] = [
  { value: 'available', title: 'Disponível', text: 'Aparece sempre que a loja estiver aberta' },
  { value: 'paused', title: 'Pausada', text: 'Some do cardápio digital e do PDV até você liberar' },
  { value: 'custom', title: 'Dias e horário', text: 'Aparece só nos dias e horários escolhidos' }
];

/** Criar ou editar categoria: tipo (itens comuns ou pizza), nome, quando aparece e em quais canais. */
export function MenuCategoryDialog({ category, isNew, onSave, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(category.name);
  const [availability, setAvailability] = useState<Availability>(
    category.paused ? 'paused' : category.schedule ? 'custom' : 'available'
  );
  const [schedule, setSchedule] = useState(category.schedule ?? DEFAULT_SCHEDULE);
  const [storefront, setStorefront] = useState(category.channels?.storefront !== false);
  const [pdv, setPdv] = useState(category.channels?.pdv !== false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<'items' | 'pizza'>(category.pizza ? 'pizza' : 'items');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (availability === 'custom' && !scheduleReady(schedule))
      return setError('Escolha os dias e um horário de início diferente do fim.');
    if (!storefront && !pdv) return setError('Deixe a categoria em pelo menos um canal, ou pause a categoria.');
    const problem = onSave({
      id: category.id,
      name,
      ...(availability === 'paused' ? { paused: true } : {}),
      ...(availability === 'custom' ? { schedule } : {}),
      ...(!storefront || !pdv ? { channels: { storefront, pdv } } : {}),
      ...(kind === 'pizza' ? { pizza: category.pizza ?? defaultPizzaConfig(newId) } : {})
    });
    if (problem) setError(problem);
  };

  return (
    <dialog ref={dialogRef} className="menu-dialog" aria-labelledby="menu-category-title" onClose={onClose}>
      <form onSubmit={submit}>
        <header>
          <h2 id="menu-category-title">{isNew ? 'Nova categoria' : 'Editar categoria'}</h2>
          <button type="button" aria-label="Fechar" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="menu-dialog-body">
          {isNew && (
            <fieldset className="menu-choice-cards menu-category-kind">
              <legend>Que tipo de categoria?</legend>
              <label className={kind === 'items' ? 'active' : ''}>
                <input type="radio" name="kind" checked={kind === 'items'} onChange={() => setKind('items')} />
                <strong>Itens comuns</strong>
                <small>Lanches, bebidas, porções, açaí: cada item com o seu preço e complementos</small>
              </label>
              <label className={kind === 'pizza' ? 'active' : ''}>
                <input type="radio" name="kind" checked={kind === 'pizza'} onChange={() => setKind('pizza')} />
                <strong>Pizza</strong>
                <small>
                  Tamanhos, bordas e massas valem para todos os sabores; cada sabor tem um preço por tamanho
                </small>
              </label>
            </fieldset>
          )}
          <label className="menu-dialog-field">
            <span>Nome da categoria</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={
                kind === 'pizza' ? 'Ex.: Pizzas tradicionais, Pizzas doces' : 'Ex.: Lanches, Bebidas, Porções'
              }
              maxLength={80}
              required
              autoFocus
            />
          </label>
          <fieldset className="menu-choice-cards">
            <legend>Disponibilidade</legend>
            {OPTIONS.map((option) => (
              <label key={option.value} className={availability === option.value ? 'active' : ''}>
                <input
                  type="radio"
                  name="availability"
                  value={option.value}
                  checked={availability === option.value}
                  onChange={() => setAvailability(option.value)}
                />
                <strong>{option.title}</strong>
                <small>{option.text}</small>
              </label>
            ))}
          </fieldset>
          {availability === 'custom' && <ScheduleFields value={schedule} onChange={setSchedule} />}
          <fieldset className="menu-channels">
            <legend>Onde aparece</legend>
            <label>
              <input type="checkbox" checked={storefront} onChange={(event) => setStorefront(event.target.checked)} />
              Cardápio digital (link e QR Code da mesa)
            </label>
            <label>
              <input type="checkbox" checked={pdv} onChange={(event) => setPdv(event.target.checked)} />
              PDV (pedidos do balcão e do salão)
            </label>
          </fieldset>
          {error && (
            <p className="menu-dialog-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="is-primary">
            {isNew ? (kind === 'pizza' ? 'Criar e montar a pizza' : 'Criar categoria') : 'Salvar categoria'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
