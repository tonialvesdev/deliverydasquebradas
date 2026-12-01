import { EQUIPE_IA } from '../../config/recursos';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { ProductPizza } from '../../types';
import { buildTemplate, PRODUCT_TEMPLATES, SEGMENTS } from '../../utils/modelosCardapio';
import { squareDataUrl, squareImage, urlToDataUrl } from '../../utils/image';
import { api } from '../../services/api/client';
import { parsePriceInput } from '../../utils/money';
import { hasRequiredChoice } from '../../utils/productOptions';
import { Icon } from '../Icon';
import { fromDraftGroups, OptionGroupsEditor, toDraftGroups } from './OptionGroupsEditor';
import { fromDraftPizza, PizzaEditor, toDraftPizza } from './PizzaEditor';
import { pizzaFromGroups } from '../../utils/pizza';
import { newId } from './menuEditor';
import { DEFAULT_SCHEDULE, ScheduleFields, scheduleReady } from './ScheduleFields';

type Props = {
  /** Produto em edição; sem ele, é um item novo na categoria `defaultCategory`. */
  product?: MenuCatalogProduct;
  defaultCategory: string;
  categories: string[];
  /** Os outros itens, para copiar os adicionais de um deles. */
  products: MenuCatalogProduct[];
  /** Categorias do tipo Pizza: nelas o item é uma pizza (tamanhos, bordas, complementos e adicionais). */
  pizzaCategories?: string[];
  /** Pizza nova: começa com os tamanhos (sem preço), bordas, complementos e adicionais desta. */
  pizzaTemplate?: ProductPizza;
  /** Transforma a categoria (de itens comuns) em categoria de pizza. */
  onMakePizzaCategory?: (category: string) => void;
  /** Salva o produto. `addAnother`: a pessoa quer cadastrar o próximo em seguida (a janela abre de novo). */
  onSave: (product: MenuCatalogProduct, addAnother?: boolean) => void;
  onClose: () => void;
};

type Tab = 'details' | 'options' | 'availability';

/** Formulário de item do cardápio: foto, nome, descrição, categoria, preço, adicionais e disponibilidade. */
export function MenuProductForm({
  product,
  defaultCategory,
  categories,
  products,
  pizzaCategories = [],
  pizzaTemplate,
  onMakePizzaCategory,
  onSave,
  onClose
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => ({
    name: product?.name ?? '',
    description: product?.description ?? '',
    category: product?.category ?? defaultCategory,
    price: product ? product.price.toFixed(2).replace('.', ',') : '',
    available: product?.available ?? true,
    soldOut: Boolean(product?.soldOut),
    image: product?.image ?? '',
    optionGroups: toDraftGroups(product?.optionGroups),
    /** Pizza: tamanhos com preço, bordas, complementos e adicionais. */
    // Pizza antiga (item comum com "Tamanho") já abre com os tamanhos, bordas e adicionais que tinha.
    pizza: product?.pizza
      ? toDraftPizza(product.pizza)
      : product
        ? toDraftPizza(pizzaFromGroups(product, newId))
        : toDraftPizza(pizzaTemplate, true)
  }));
  const isPizza = pizzaCategories.includes(draft.category);
  // Categoria com "pizza" no nome que ainda é de itens comuns (criada antes do tipo Pizza). Combos ficam de fora.
  const looksLikePizza =
    !isPizza && /pizza/i.test(draft.category) && !/combo/i.test(draft.category) && Boolean(onMakePizzaCategory);
  const addAnother = useRef(false);
  const [scheduled, setScheduled] = useState(Boolean(product?.schedule));
  const [schedule, setSchedule] = useState(product?.schedule ?? DEFAULT_SCHEDULE);
  const [message, setMessage] = useState('');
  const [generating, setGenerating] = useState(false);
  /** Abas da janela, como no portal do iFood: detalhes do item, complementos e quando ele aparece. */
  const [tab, setTab] = useState<Tab>('details');
  // Fechar com Esc, no × ou em Cancelar pergunta antes de jogar fora o que foi mudado.
  const initial = useRef(JSON.stringify({ draft, scheduled, schedule }));
  const close = () => {
    const changed = JSON.stringify({ draft, scheduled, schedule }) !== initial.current;
    if (!changed || window.confirm('Sair sem salvar as alterações deste item?')) onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    // A página atrás da janela não rola junto.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  /** Lia cria a foto do prato pelo nome e pela descrição (leva alguns segundos). */
  const generatePhoto = async () => {
    if (draft.name.trim().length < 2) return setMessage('Escreva o nome do produto antes de pedir a foto para a Lia.');
    setGenerating(true);
    setMessage('A Lia está criando a foto. Leva uns 20 a 60 segundos…');
    try {
      const result = await api.liaProductPhoto({
        name: draft.name.trim(),
        description: draft.description.trim(),
        category: draft.category.trim()
      });
      const image = await squareDataUrl(result.dataUrl, 640);
      setDraft((current) => ({ ...current, image }));
      setMessage('Foto criada pela Lia. Gostou? É só salvar. Não gostou? Peça outra.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'A Lia não conseguiu criar a foto agora.');
    } finally {
      setGenerating(false);
    }
  };
  const applyTemplate = (templateId: string) => {
    const built = buildTemplate(templateId, [], newId);
    if (!built) return;
    setDraft((current) => ({
      ...current,
      name: current.name.trim() ? current.name : built.product.name,
      description: current.description.trim() ? current.description : built.product.description,
      price: current.price.trim() ? current.price : built.product.price.toFixed(2).replace('.', ','),
      optionGroups: toDraftGroups(built.product.optionGroups)
    }));
    setMessage(`Modelo "${built.product.name}" aplicado. Ajuste nomes e preços e salve.`);
    // A foto de exemplo entra se o produto ainda não tem foto.
    if (built.photo)
      void urlToDataUrl(built.photo)
        .then((image) => setDraft((current) => (current.image ? current : { ...current, image })))
        .catch(() => undefined);
  };
  const withOptions = products.filter((item) => item.id !== product?.id && item.optionGroups?.length);
  const requiredChoice = draft.optionGroups.some((group) => group.min >= 1);

  const handleImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    // A foto é recortada e reduzida aqui: uma foto de celular de vários MB vira ~100 KB,
    // que cabe no banco e abre rápido no cardápio do cliente.
    squareImage(file, { size: 640 })
      .then((image) => {
        setDraft((current) => ({ ...current, image }));
        setMessage('');
      })
      .catch((error) => {
        setMessage(error instanceof Error ? error.message : 'Não foi possível usar essa foto.');
        event.target.value = '';
      });
  };

  const copyOptions = (id: string) => {
    const source = products.find((item) => item.id === id);
    if (!source?.optionGroups?.length) return;
    // Cópia com ids novos: editar os adicionais deste item não mexe no outro.
    const copied = toDraftGroups(
      source.optionGroups.map((group) => ({
        ...group,
        id: newId(),
        options: group.options.map((option) => ({ ...option, id: newId() }))
      }))
    );
    setDraft((current) => ({ ...current, optionGroups: [...current.optionGroups, ...copied] }));
    setMessage(`Adicionais de "${source.name}" copiados. Confira e salve.`);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPizza) return submitPizza();
    const price = parsePriceInput(String(draft.price ?? ''));
    const parsedGroups = fromDraftGroups(draft.optionGroups);
    if ('error' in parsedGroups) {
      setTab('options');
      return setMessage(parsedGroups.error);
    }
    // Preço base zero só com escolha obrigatória (o preço vem do tamanho, por exemplo).
    const zeroAllowed = hasRequiredChoice({ optionGroups: parsedGroups.groups });
    if (
      !draft.name.trim() ||
      !draft.category.trim() ||
      !Number.isFinite(price) ||
      price < 0 ||
      (price === 0 && !zeroAllowed)
    ) {
      setTab('details');
      return setMessage(
        zeroAllowed
          ? 'Preencha nome, categoria e um preço válido.'
          : 'Preencha nome, categoria e um preço válido. Para preço zero, crie uma escolha obrigatória (ex.: Tamanho).'
      );
    }
    if (!categories.includes(draft.category)) {
      setTab('details');
      return setMessage(
        draft.category
          ? `A categoria "${draft.category}" mudou de nome ou foi excluída. Escolha a categoria de novo.`
          : 'Escolha a categoria do item.'
      );
    }
    if (scheduled && !scheduleReady(schedule)) {
      setTab('availability');
      return setMessage('Escolha os dias e um horário de início diferente do fim.');
    }
    onSave(
      {
        id: product?.id ?? newId(),
        name: draft.name.trim(),
        description: draft.description.trim(),
        category: draft.category.trim(),
        price,
        available: draft.available,
        ...(draft.soldOut ? { soldOut: true } : {}),
        ...(scheduled ? { schedule } : {}),
        image: draft.image || undefined,
        optionGroups: parsedGroups.groups.length ? parsedGroups.groups : undefined
      },
      addAnother.current
    );
  };

  /** Pizza: nome, tamanhos com preço (pelo menos um) e as listas; os complementos saem daqui ao salvar. */
  const submitPizza = () => {
    if (!draft.name.trim()) {
      setTab('details');
      return setMessage('Escreva o nome da pizza.');
    }
    const parsed = fromDraftPizza(draft.pizza);
    if ('error' in parsed) {
      setTab('details');
      return setMessage(parsed.error);
    }
    if (scheduled && !scheduleReady(schedule)) {
      setTab('availability');
      return setMessage('Escolha os dias e um horário de início diferente do fim.');
    }
    onSave(
      {
        id: product?.id ?? newId(),
        name: draft.name.trim(),
        description: draft.description.trim(),
        category: draft.category.trim(),
        price: 0,
        available: draft.available,
        ...(draft.soldOut ? { soldOut: true } : {}),
        ...(scheduled ? { schedule } : {}),
        image: draft.image || undefined,
        pizza: parsed.pizza
      },
      addAnother.current
    );
  };

  const optionCount = draft.optionGroups.length;
  const tabs: { id: Tab; label: string }[] = isPizza
    ? [
        { id: 'details', label: 'Pizza' },
        { id: 'availability', label: 'Disponibilidade' }
      ]
    : [
        { id: 'details', label: 'Detalhes do item' },
        { id: 'options', label: optionCount ? `Complementos (${optionCount})` : 'Complementos' },
        { id: 'availability', label: 'Disponibilidade' }
      ];

  // No corpo da página: dentro do painel, a transição de tela (transform) prendia a janela na área do conteúdo.
  return createPortal(
    <div className="menu-product-modal" role="presentation">
      <section
        className="menu-product-form-panel is-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="menu-product-title"
      >
        <header>
          <div>
            <span>{isPizza ? `Pizza de ${draft.category}` : product ? 'Produto existente' : 'Novo produto'}</span>
            <h2 id="menu-product-title">
              {product ? `Editar ${product.name}` : isPizza ? 'Adicionar pizza' : 'Adicionar item'}
            </h2>
          </div>
          <button type="button" aria-label="Fechar" onClick={close}>
            ×
          </button>
        </header>
        <nav className="menu-product-tabs" role="tablist" aria-label="Partes do item">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'is-active' : ''}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <form id="menu-product-form" onSubmit={submit} noValidate>
          <div className="menu-product-tab menu-product-details" hidden={tab !== 'details'}>
            <div className="menu-product-media">
              <div
                className={`menu-photo-upload${draft.image ? ' has-image' : ''}`}
                onClick={() => fileInputRef.current?.click()}
              >
                {draft.image ? (
                  <img src={draft.image} alt="Pré-visualização do produto" />
                ) : (
                  <div>
                    <b aria-hidden="true">
                      <Icon name="camera" />
                    </b>
                    <strong>Adicionar foto</strong>
                    <span>JPG, PNG ou WebP · até 10 MB</span>
                  </div>
                )}
                <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} />
                {generating && <span className="menu-photo-generating">A Lia está criando a foto…</span>}
                {draft.image && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setDraft((current) => ({ ...current, image: '' }));
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    Trocar foto
                  </button>
                )}
              </div>
              {EQUIPE_IA && (
              <button
                type="button"
                className="menu-lia-photo"
                disabled={generating}
                onClick={() => void generatePhoto()}
              >
                <span className="agent-face agent-face-lia" aria-hidden="true" />
                {generating ? 'Criando a foto…' : draft.image ? 'Pedir outra foto para a Lia' : 'Gerar foto com a Lia'}
              </button>
              )}
            </div>
            <div className="menu-product-fields">
              {looksLikePizza && (
                <div className="menu-pizza-convert" role="note">
                  <span>
                    <strong>"{draft.category}" é uma categoria de itens comuns.</strong> Transforme em categoria de
                    pizza para cadastrar os tamanhos com preço e as bordas aqui mesmo.
                  </span>
                  <button type="button" onClick={() => onMakePizzaCategory!(draft.category)}>
                    Transformar em categoria de pizza
                  </button>
                </div>
              )}
              {!product && !isPizza && (
                <label className="menu-template-pick">
                  Começar de um modelo
                  <select value="" onChange={(event) => event.target.value && applyTemplate(event.target.value)}>
                    <option value="">Escolha um modelo pronto (opcional)…</option>
                    {SEGMENTS.map((segment) => (
                      <optgroup key={segment.id} label={segment.label}>
                        {PRODUCT_TEMPLATES.filter((template) => template.segment === segment.id).map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {isPizza ? 'Nome da pizza' : 'Nome do produto'}
                <input
                  value={draft.name}
                  maxLength={120}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder={isPizza ? 'Ex.: Calabresa' : 'Ex.: X-Salada'}
                />
              </label>
              <label>
                Descrição
                <textarea
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  placeholder={
                    isPizza ? 'Ingredientes: molho, mussarela, calabresa, cebola' : 'Ingredientes ou detalhes do item'
                  }
                  rows={isPizza ? 2 : 4}
                />
              </label>
              <div className="menu-form-row">
                <label>
                  Categoria
                  <select
                    value={draft.category}
                    onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                  >
                    {/* A categoria foi renomeada ou excluída com o formulário aberto: mostra o nome antigo para a pessoa trocar. */}
                    {!categories.includes(draft.category) && (
                      <option value={draft.category} disabled>
                        {draft.category || 'Escolha a categoria'}
                      </option>
                    )}
                    {categories.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
                {!isPizza && (
                  <label>
                    {requiredChoice ? 'Preço base (R$)' : 'Preço (R$)'}
                    <input
                      inputMode="decimal"
                      value={draft.price}
                      onChange={(event) => setDraft({ ...draft, price: event.target.value })}
                      placeholder="0,00"
                    />
                  </label>
                )}
              </div>
              {isPizza && (
                <PizzaEditor
                  value={draft.pizza}
                  onChange={(pizza) => {
                    setDraft((current) => ({ ...current, pizza }));
                    setMessage('');
                  }}
                />
              )}
              {requiredChoice && !isPizza && (
                <small className="menu-product-hint">
                  O preço final vem da escolha obrigatória (ex.: o tamanho), na aba Complementos.
                </small>
              )}
            </div>
          </div>

          <div className="menu-product-tab" hidden={tab !== 'options' || isPizza}>
            <OptionGroupsEditor
              groups={draft.optionGroups}
              onChange={(optionGroups) => setDraft((current) => ({ ...current, optionGroups }))}
            />
            {withOptions.length > 0 && (
              <label className="menu-copy-options">
                Copiar adicionais de outro item
                <select value="" onChange={(event) => copyOptions(event.target.value)}>
                  <option value="">Escolha o item…</option>
                  {withOptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.optionGroups!.map((group) => group.name).join(', ')})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="menu-product-tab menu-product-availability" hidden={tab !== 'availability'}>
            <label className="menu-availability">
              <input
                type="checkbox"
                checked={draft.available}
                onChange={(event) => setDraft({ ...draft, available: event.target.checked })}
              />
              <span>
                <strong>Produto à venda</strong>
                <small>Desmarcado, o item fica pausado: some do cardápio digital e do PDV.</small>
              </span>
            </label>
            <label className="menu-availability">
              <input
                type="checkbox"
                checked={draft.soldOut}
                onChange={(event) => setDraft({ ...draft, soldOut: event.target.checked })}
              />
              <span>
                <strong>Esgotado</strong>
                <small>Continua no cardápio com o selo "Esgotado", mas ninguém consegue pedir.</small>
              </span>
            </label>
            <label className="menu-availability">
              <input type="checkbox" checked={scheduled} onChange={(event) => setScheduled(event.target.checked)} />
              <span>
                <strong>Só em alguns dias e horários</strong>
                <small>Ex.: almoço executivo de segunda a sexta, das 11h às 15h.</small>
              </span>
            </label>
            {scheduled && <ScheduleFields value={schedule} onChange={setSchedule} />}
          </div>
        </form>
        <footer className="menu-product-footer">
          {message ? (
            <p className="menu-dialog-error" role="status">
              {message}
            </p>
          ) : (
            <span />
          )}
          <div className="menu-form-actions">
            <button type="button" onClick={close}>
              Cancelar
            </button>
            {!product && (
              <button
                type="submit"
                form="menu-product-form"
                className="is-secondary"
                onClick={() => {
                  addAnother.current = true;
                }}
              >
                {isPizza ? 'Salvar e criar outra' : 'Salvar e adicionar outro'}
              </button>
            )}
            <button
              type="submit"
              form="menu-product-form"
              onClick={() => {
                addAnother.current = false;
              }}
            >
              {product ? 'Salvar alterações' : isPizza ? 'Salvar pizza' : 'Salvar produto'}
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body
  );
}
