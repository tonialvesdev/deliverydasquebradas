import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import type { OptionLibraryGroup, PizzaConfig } from '../../types';
import { buildTemplate, PRODUCT_TEMPLATES, SEGMENTS } from '../../utils/modelosCardapio';
import { squareDataUrl, squareImage, urlToDataUrl } from '../../utils/image';
import { api } from '../../services/api/client';
import { parsePriceInput } from '../../utils/money';
import { hasRequiredChoice } from '../../utils/productOptions';
import { Icon } from '../Icon';
import { fromDraftGroups, OptionGroupsEditor, toDraftGroups } from './OptionGroupsEditor';
import { newId } from './menuEditor';
import { DEFAULT_SCHEDULE, ScheduleFields, scheduleReady } from './ScheduleFields';

type Props = {
  /** Produto em edição; sem ele, é um item novo na categoria `defaultCategory`. */
  product?: MenuCatalogProduct;
  defaultCategory: string;
  categories: string[];
  /** Os outros itens, para copiar os adicionais de um deles. */
  products: MenuCatalogProduct[];
  /** Biblioteca de complementos (listas usadas em vários produtos). */
  library?: OptionLibraryGroup[];
  /** Categorias de pizza (nome → tamanhos): nelas o item é um sabor, com um preço por tamanho. */
  pizzaConfigs?: Record<string, PizzaConfig>;
  /**
   * Salva o produto; `library` vem junto quando um modelo criou listas novas na biblioteca.
   * `addAnother`: a pessoa quer cadastrar o próximo em seguida (a janela abre de novo, vazia).
   */
  onSave: (product: MenuCatalogProduct, library?: OptionLibraryGroup[], addAnother?: boolean) => void;
  onClose: () => void;
};

type Tab = 'details' | 'options' | 'availability';

/** Formulário de item do cardápio: foto, nome, descrição, categoria, preço, adicionais e disponibilidade. */
export function MenuProductForm({
  product,
  defaultCategory,
  categories,
  products,
  library: savedLibrary = [],
  pizzaConfigs = {},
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
    /** Sabor de pizza: preço em cada tamanho (desmarcado = o sabor não existe nesse tamanho). */
    sizePrices: Object.fromEntries(
      (pizzaConfigs[product?.category ?? defaultCategory]?.sizes ?? []).map((size) => {
        const price = product?.sizePrices?.[size.id];
        return [
          size.id,
          price !== undefined
            ? { on: true, value: price.toFixed(2).replace('.', ',') }
            : { on: !product?.sizePrices, value: '' }
        ];
      })
    ) as Record<string, { on: boolean; value: string }>
  }));
  const pizza = pizzaConfigs[draft.category];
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
  // Um modelo pode trazer listas novas para a biblioteca: ficam aqui até salvar o produto.
  const [library, setLibrary] = useState(savedLibrary);
  const libraryChanged = library !== savedLibrary;

  const applyTemplate = (templateId: string) => {
    const built = buildTemplate(templateId, library, newId);
    if (!built) return;
    setLibrary(built.library);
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
    if (pizza) return submitFlavor(pizza);
    const price = parsePriceInput(String(draft.price ?? ''));
    const parsedGroups = fromDraftGroups(draft.optionGroups, library);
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
      libraryChanged ? library : undefined,
      addAnother.current
    );
  };

  /** Sabor de pizza: nome e um preço por tamanho; os complementos saem da categoria. */
  const submitFlavor = (config: PizzaConfig) => {
    if (!draft.name.trim()) {
      setTab('details');
      return setMessage('Escreva o nome do sabor.');
    }
    const sizePrices: Record<string, number> = {};
    for (const size of config.sizes) {
      const cell = draft.sizePrices[size.id];
      if (!cell?.on) continue;
      const price = parsePriceInput(cell.value);
      if (!Number.isFinite(price) || price <= 0) {
        setTab('details');
        return setMessage(`Coloque o preço do sabor no tamanho ${size.name} (ou desmarque esse tamanho).`);
      }
      sizePrices[size.id] = price;
    }
    if (!Object.keys(sizePrices).length) {
      setTab('details');
      return setMessage('Marque pelo menos um tamanho e coloque o preço.');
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
        sizePrices
      },
      undefined,
      addAnother.current
    );
  };

  const optionCount = draft.optionGroups.length;
  const tabs: { id: Tab; label: string }[] = pizza
    ? [
        { id: 'details', label: 'Sabor e preços' },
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
            <span>{pizza ? `Sabor de ${draft.category}` : product ? 'Produto existente' : 'Novo produto'}</span>
            <h2 id="menu-product-title">
              {product ? `Editar ${product.name}` : pizza ? 'Adicionar sabor' : 'Adicionar item'}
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
              <button
                type="button"
                className="menu-lia-photo"
                disabled={generating}
                onClick={() => void generatePhoto()}
              >
                <span className="agent-face agent-face-lia" aria-hidden="true" />
                {generating ? 'Criando a foto…' : draft.image ? 'Pedir outra foto para a Lia' : 'Gerar foto com a Lia'}
              </button>
            </div>
            <div className="menu-product-fields">
              {!product && !pizza && (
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
                {pizza ? 'Nome do sabor' : 'Nome do produto'}
                <input
                  value={draft.name}
                  maxLength={120}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder={pizza ? 'Ex.: Frango com catupiry' : 'Ex.: X-Salada'}
                />
              </label>
              <label>
                Descrição
                <textarea
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  placeholder={
                    pizza
                      ? 'Ingredientes: molho, mussarela, frango, catupiry, orégano'
                      : 'Ingredientes ou detalhes do item'
                  }
                  rows={pizza ? 3 : 4}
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
                {!pizza && (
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
              {pizza && (
                <fieldset className="pizza-flavor-prices">
                  <legend>Preço por tamanho</legend>
                  {pizza.sizes.map((size) => {
                    const cell = draft.sizePrices[size.id] ?? { on: false, value: '' };
                    const setCell = (change: Partial<typeof cell>) =>
                      setDraft((current) => ({
                        ...current,
                        sizePrices: { ...current.sizePrices, [size.id]: { ...cell, ...change } }
                      }));
                    return (
                      <div key={size.id} className={`pizza-flavor-price${cell.on ? ' is-on' : ''}`}>
                        <label>
                          <input
                            type="checkbox"
                            checked={cell.on}
                            onChange={(event) => setCell({ on: event.target.checked })}
                          />
                          <strong>{size.name}</strong>
                          <small>
                            {size.slices ? `${size.slices} fatias · ` : ''}
                            {size.maxFlavors === 1 ? '1 sabor' : `até ${size.maxFlavors} sabores`}
                          </small>
                        </label>
                        <span className="pizza-flavor-input">
                          R$
                          <input
                            inputMode="decimal"
                            placeholder="0,00"
                            aria-label={`Preço no tamanho ${size.name}`}
                            disabled={!cell.on}
                            value={cell.value}
                            onChange={(event) => setCell({ on: true, value: event.target.value })}
                          />
                        </span>
                      </div>
                    );
                  })}
                  <small className="menu-product-hint">
                    Desmarque o tamanho em que este sabor não existe. Bordas, massas e adicionais vêm da categoria.
                  </small>
                </fieldset>
              )}
              {requiredChoice && !pizza && (
                <small className="menu-product-hint">
                  O preço final vem da escolha obrigatória (ex.: o tamanho), na aba Complementos.
                </small>
              )}
            </div>
          </div>

          <div className="menu-product-tab" hidden={tab !== 'options' || Boolean(pizza)}>
            <OptionGroupsEditor
              library={library}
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
                Salvar e adicionar outro
              </button>
            )}
            <button
              type="submit"
              form="menu-product-form"
              onClick={() => {
                addAnother.current = false;
              }}
            >
              {product ? 'Salvar alterações' : pizza ? 'Salvar sabor' : 'Salvar produto'}
            </button>
          </div>
        </footer>
      </section>
    </div>,
    document.body
  );
}
