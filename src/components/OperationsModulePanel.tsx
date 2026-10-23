import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react';
import type { Business, StorefrontSettings } from '../types';
import { loadMenuCatalog, saveMenuCatalog, type MenuCatalogProduct } from '../services/menuCatalog';
import { api } from '../services/api/client';
import { squareImage } from '../utils/image';
import { ProductArt } from './ProductArt';
import { CategoryIcon } from './pdv/CategoryIcon';
import { Icon } from './Icon';

export type OperationsModule =
  | 'scheduled'
  | 'menu'
  | 'kds'
  | 'invoices'
  | 'advanced'
  | 'payment'
  | 'salon-settings'
  | 'robot';

type ModuleDefinition = {
  eyebrow: string;
  title: string;
  description: string;
  accent: string;
  metrics: { label: string; value: string; detail: string }[];
  columns: { title: string; rows: { title: string; detail: string; value?: string; status?: string }[] }[];
};

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const emptyProduct = { name: '', description: '', category: 'Combos', price: '', available: true, image: '' };
const productCategories = ['Combos', 'Pizzas tradicionais', 'Pizzas especiais', 'Bebidas', 'Sobremesas'];

function MenuManager({ business, onBack }: { business: Business; onBack: () => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [products, setProducts] = useState<MenuCatalogProduct[]>(() => loadMenuCatalog(business.id));
  const [formOpen, setFormOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyProduct);
  const [message, setMessage] = useState('');
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const storefrontUrl = storefront ? `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${storefront.slug}` : '';

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(business.id);
    api.storefrontAdmin().then(async ({ products, settings }) => {
      if (!active) return;
      setStorefront(settings);
      if (products.length) {
        setProducts(products);
        saveMenuCatalog(business.id, products);
        return;
      }
      const migrated = await api.saveStorefrontCatalog(localProducts);
      if (active) setProducts(migrated);
    }).catch((error) => {
      if (active) setMessage(error instanceof Error ? error.message : 'Não foi possível sincronizar o cardápio.');
    });
    return () => { active = false; };
  }, [business.id]);

  const persistProducts = (next: MenuCatalogProduct[]) => {
    setProducts(next);
    try {
      saveMenuCatalog(business.id, next);
      setMessage('Salvando cardápio…');
      void api.saveStorefrontCatalog(next).then((saved) => {
        setProducts(saved);
        saveMenuCatalog(business.id, saved);
        setMessage('Cardápio publicado e atualizado.');
      }).catch((error) => setMessage(error instanceof Error ? error.message : 'Não foi possível publicar o cardápio.'));
    } catch {
      setMessage('O item foi adicionado, mas a foto é grande demais para ficar salva neste computador.');
    }
  };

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

  const openNewProduct = () => {
    setEditingProductId(null);
    setDraft(emptyProduct);
    setCategoryOpen(false);
    setMessage('');
    setFormOpen(true);
  };

  const openProductEditor = (product: MenuCatalogProduct) => {
    setEditingProductId(product.id);
    setDraft({
      name: product.name,
      description: product.description,
      category: product.category,
      price: product.price.toFixed(2).replace('.', ','),
      available: product.available,
      image: product.image ?? ''
    });
    setCategoryOpen(false);
    setMessage('');
    setFormOpen(true);
  };

  const closeProductForm = () => {
    setFormOpen(false);
    setEditingProductId(null);
    setCategoryOpen(false);
    setDraft(emptyProduct);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const addProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(String(draft.price).replace(',', '.'));
    if (!draft.name.trim() || !draft.category.trim() || !Number.isFinite(price) || price <= 0) {
      setMessage('Preencha nome, categoria e um preço válido.');
      return;
    }
    const product: MenuCatalogProduct = {
      id: editingProductId ?? globalThis.crypto?.randomUUID?.() ?? `product-${Date.now()}`,
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category.trim(),
      price,
      available: draft.available,
      image: draft.image || undefined
    };
    persistProducts(editingProductId ? products.map((current) => current.id === editingProductId ? product : current) : [product, ...products]);
    setSelectedCategory(product.category);
    setDraft(emptyProduct);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFormOpen(false);
    setEditingProductId(null);
  };

  const toggleAvailability = (id: string) => {
    persistProducts(products.map((product) => product.id === id ? { ...product, available: !product.available } : product));
  };

  const categories = new Set(products.map((product) => product.category)).size;
  const activeProducts = products.filter((product) => product.available).length;
  const categoryFilters = ['Todas', ...Array.from(new Set([...productCategories, ...products.map((product) => product.category)]))];
  const visibleProducts = selectedCategory === 'Todas' ? products : products.filter((product) => product.category === selectedCategory);

  return (
    <section className="operations-module menu-catalog" style={{ '--module-accent': '#58677c' } as CSSProperties}>
      <header className="operations-module-header menu-catalog-header">
        <div>
          <button type="button" onClick={onBack}>‹ Visão geral</button>
          <p>Catálogo de vendas</p>
          <h1>Gestor de cardápio</h1>
          <span>Cadastre produtos, fotos, preços e disponibilidade em um só lugar.</span>
        </div>
        <button className="menu-add-button" type="button" onClick={openNewProduct}><Icon name="plus" /> Adicionar item</button>
      </header>

      <div className="operations-metrics menu-catalog-metrics">
        <article><span>Produtos cadastrados</span><strong>{products.length}</strong><small>{categories} categorias no cardápio</small></article>
        <article><span>Disponíveis</span><strong>{activeProducts}</strong><small>Prontos para receber pedidos</small></article>
        <article><span>Indisponíveis</span><strong>{products.length - activeProducts}</strong><small>Ocultos temporariamente</small></article>
      </div>

      {storefront && <section className="menu-publish-card">
        <div><span>Link público do cardápio</span><strong>{storefrontUrl}</strong><small>{storefront.acceptingOrders ? 'Loja aberta para novos pedidos' : 'Loja pausada para novos pedidos'}</small></div>
        <div><button type="button" onClick={() => { void navigator.clipboard.writeText(storefrontUrl); setMessage('Link do cardápio copiado.'); }}>Copiar link</button><a href={storefrontUrl} target="_blank" rel="noreferrer">Abrir cardápio</a><button type="button" className={storefront.acceptingOrders ? 'is-pause' : ''} onClick={() => { void api.saveStorefrontSettings({ acceptingOrders: !storefront.acceptingOrders }).then(setStorefront).catch((error) => setMessage(error instanceof Error ? error.message : 'Não foi possível alterar a loja.')); }}>{storefront.acceptingOrders ? 'Pausar pedidos' : 'Receber pedidos'}</button></div>
      </section>}

      {message && <div className="menu-form-message" role="status">{message}</div>}

      <div className={`menu-catalog-layout${formOpen ? ' form-is-open' : ''}`}>
        <section className="menu-products-panel">
          <header><div><h2>Categorias</h2><span>Selecione uma categoria para visualizar seus produtos.</span></div><b>{categoryFilters.length - 1}</b></header>
          <nav className="menu-category-filter" aria-label="Filtrar itens por categoria">
            {categoryFilters.map((category) => {
              const count = category === 'Todas' ? products.length : products.filter((product) => product.category === category).length;
              return <button type="button" className={selectedCategory === category ? 'active' : ''} aria-pressed={selectedCategory === category} key={category} onClick={() => setSelectedCategory(category)}><span aria-hidden="true" className="menu-category-icon"><CategoryIcon category={category === 'Todas' ? 'Todos' : category} /></span><strong>{category}</strong><small>{count} {count === 1 ? 'item' : 'itens'}</small></button>;
            })}
          </nav>
          <div className="menu-items-heading"><div><h3>{selectedCategory === 'Todas' ? 'Todos os itens' : selectedCategory}</h3><span>Use o controle para pausar ou publicar um produto.</span></div><b>{visibleProducts.length}</b></div>
          <div className="menu-product-grid">
            {visibleProducts.map((product) => (
              <article className="menu-product-card" key={product.id}>
                <div className={`menu-product-photo${product.image ? ' has-image' : ''}`}>
                  {product.image ? <img src={product.image} alt={`Foto de ${product.name}`} /> : <ProductArt category={product.category} name={product.name} />}
                </div>
                <div className="menu-product-copy"><small>{product.category}</small><strong>{product.name}</strong><p>{product.description || 'Sem descrição cadastrada'}</p><b>{money(product.price)}</b></div>
                <div className="menu-product-actions">
                  <button className={`menu-product-status${product.available ? ' is-available' : ''}`} type="button" onClick={() => toggleAvailability(product.id)} aria-pressed={product.available}>
                    <i />{product.available ? 'Disponível' : 'Indisponível'}
                  </button>
                  <button className="menu-product-edit" type="button" onClick={() => openProductEditor(product)} aria-label={`Editar ${product.name}`}><span aria-hidden="true"><Icon name="pencil" /></span> Editar</button>
                </div>
              </article>
            ))}
            {visibleProducts.length === 0 && <div className="menu-category-empty"><strong>Nenhum item nesta categoria</strong><span>Use “Adicionar item” para cadastrar o primeiro produto.</span></div>}
          </div>
        </section>

        {formOpen && (
          <aside className="menu-product-form-panel" aria-label={editingProductId ? 'Editar produto do cardápio' : 'Adicionar item ao cardápio'}>
            <header><div><span>{editingProductId ? 'Produto existente' : 'Novo produto'}</span><h2>{editingProductId ? 'Editar produto' : 'Adicionar item'}</h2></div><button type="button" aria-label="Fechar formulário" onClick={closeProductForm}>×</button></header>
            <form onSubmit={addProduct}>
              <div className={`menu-photo-upload${draft.image ? ' has-image' : ''}`} onClick={() => fileInputRef.current?.click()}>
                {draft.image ? <img src={draft.image} alt="Pré-visualização do produto" /> : <div><b aria-hidden="true"><Icon name="camera" /></b><strong>Adicionar foto</strong><span>JPG, PNG ou WebP · até 10 MB</span></div>}
                <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} />
                {draft.image && <button type="button" onClick={(event) => { event.stopPropagation(); setDraft((current) => ({ ...current, image: '' })); if (fileInputRef.current) fileInputRef.current.value = ''; }}>Trocar foto</button>}
              </div>
              <label>Nome do produto<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Ex.: Pizza Portuguesa" /></label>
              <label>Descrição<textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="Ingredientes ou detalhes do item" rows={3} /></label>
              <div className="menu-form-row">
                <div className="menu-form-field">
                  <span>Categoria</span>
                  <div className={`menu-category-select${categoryOpen ? ' is-open' : ''}`}>
                    <button type="button" aria-haspopup="listbox" aria-expanded={categoryOpen} onClick={() => setCategoryOpen((open) => !open)}>
                      <span>{draft.category}</span><i aria-hidden="true" />
                    </button>
                    {categoryOpen && <div role="listbox" aria-label="Categorias do produto">{productCategories.map((category) => <button type="button" role="option" aria-selected={draft.category === category} key={category} onClick={() => { setDraft({ ...draft, category }); setCategoryOpen(false); }}>{category}<span aria-hidden="true">✓</span></button>)}</div>}
                  </div>
                </div>
                <label>Preço (R$)<input required inputMode="decimal" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} placeholder="0,00" /></label>
              </div>
              <label className="menu-availability"><input type="checkbox" checked={draft.available} onChange={(event) => setDraft({ ...draft, available: event.target.checked })} /><span><strong>Produto disponível</strong><small>O item poderá ser usado em novos pedidos.</small></span></label>
              <div className="menu-form-actions"><button type="button" onClick={closeProductForm}>Cancelar</button><button type="submit">{editingProductId ? 'Salvar alterações' : 'Salvar produto'}</button></div>
            </form>
          </aside>
        )}
      </div>
    </section>
  );
}

function definitions(business: Business, totalOrders: number): Record<Exclude<OperationsModule, 'robot'>, ModuleDefinition> {
  const ticket = business.averageTicket || 49.9;
  return {
    scheduled: {
      eyebrow: 'Agenda de pedidos', title: 'Pedidos agendados', description: 'Organize retiradas e entregas programadas sem misturar com a fila imediata.', accent: '#3273ff',
      metrics: [
        { label: 'Agendados hoje', value: '4', detail: '3 entregas e 1 retirada' },
        { label: 'Próximos 7 dias', value: '18', detail: `Previsão de ${money(ticket * 18)}` },
        { label: 'Próximo pedido', value: '18:30', detail: 'Separar em 42 minutos' }
      ],
      columns: [{ title: 'Agenda de hoje', rows: [
        { title: '#1058 · Mariana Costa', detail: '18:30 · Entrega · 3 itens', value: money(86.9), status: 'Confirmado' },
        { title: '#1059 · Lucas Mendes', detail: '19:10 · Retirada · 2 itens', value: money(58), status: 'Confirmado' },
        { title: '#1060 · Carla Nunes', detail: '20:00 · Entrega · 5 itens', value: money(142.5), status: 'Aguardando' },
        { title: '#1061 · Renata Lima', detail: '21:15 · Entrega · 2 itens', value: money(64.9), status: 'Confirmado' }
      ] }]
    },
    menu: {
      eyebrow: 'Catálogo de vendas', title: 'Gestor de cardápio', description: 'Acompanhe disponibilidade, preços e desempenho dos itens vendidos.', accent: '#58677c',
      metrics: [
        { label: 'Produtos ativos', value: '48', detail: '6 categorias publicadas' },
        { label: 'Indisponíveis', value: '3', detail: 'Precisam de revisão' },
        { label: 'Mais vendido', value: 'Combo casal', detail: '126 unidades no mês' }
      ],
      columns: [
        { title: 'Categorias', rows: [
          { title: 'Combos', detail: '8 produtos', status: 'Ativa' }, { title: 'Pizzas tradicionais', detail: '14 produtos', status: 'Ativa' }, { title: 'Pizzas especiais', detail: '10 produtos', status: 'Ativa' }, { title: 'Bebidas', detail: '9 produtos', status: 'Ativa' }
        ] },
        { title: 'Atenção no cardápio', rows: [
          { title: 'Suco natural', detail: 'Estoque baixo', value: money(11.9), status: 'Revisar' }, { title: 'Combo família', detail: 'Foto desatualizada', value: money(129.9), status: 'Revisar' }, { title: 'Chocolate crocante', detail: 'Disponível novamente', value: money(44.9), status: 'Publicado' }
        ] }
      ]
    },
    kds: {
      eyebrow: 'Produção em tempo real', title: 'Cozinha · KDS', description: 'Veja prioridades, tempo de preparo e pedidos prontos para expedição.', accent: '#dd8a12',
      metrics: [
        { label: 'Na fila', value: '7', detail: '2 pedidos prioritários' },
        { label: 'Tempo médio', value: '18 min', detail: 'Meta configurada: 25 min' },
        { label: 'Prontos', value: '3', detail: 'Aguardando retirada' }
      ],
      columns: [
        { title: 'Preparar agora', rows: [
          { title: '#1051 · 2 pizzas', detail: 'Entrou há 14 min', status: 'Prioridade' }, { title: '#1053 · Combo família', detail: 'Entrou há 9 min', status: 'Em preparo' }, { title: '#1054 · 1 calabresa', detail: 'Entrou há 6 min', status: 'Em preparo' }
        ] },
        { title: 'Expedição', rows: [
          { title: '#1048 · Entrega', detail: 'Conferido e embalado', status: 'Pronto' }, { title: '#1049 · Retirada', detail: 'Cliente avisado', status: 'Pronto' }, { title: '#1050 · Mesa 4', detail: 'Levar ao salão', status: 'Pronto' }
        ] }
      ]
    },
    invoices: {
      eyebrow: 'Controle fiscal', title: 'Notas fiscais', description: 'Acompanhe emissões vinculadas aos pedidos e pendências da operação.', accent: '#16806d',
      metrics: [
        { label: 'Emitidas no mês', value: '84', detail: money(ticket * 84) },
        { label: 'Aguardando emissão', value: '3', detail: 'Pedidos finalizados hoje' },
        { label: 'Com falha', value: '1', detail: 'Cadastro fiscal incompleto' }
      ],
      columns: [{ title: 'Emissões recentes', rows: [
        { title: 'NF #000084 · Pedido #1050', detail: 'Emitida hoje às 23:24', value: money(210.6), status: 'Autorizada' },
        { title: 'NF #000083 · Pedido #1049', detail: 'Emitida hoje às 23:16', value: money(49.9), status: 'Autorizada' },
        { title: 'Pedido #1047', detail: 'Aguardando dados do cliente', value: money(78.4), status: 'Pendente' },
        { title: 'Pedido #1046', detail: 'Rejeição: CPF inválido', value: money(63.9), status: 'Revisar' }
      ] }]
    },
    advanced: {
      eyebrow: 'Saúde da operação', title: 'Gestão avançada', description: 'Reúna os sinais importantes do delivery para decidir onde agir primeiro.', accent: '#7653bd',
      metrics: [
        { label: 'Pedidos analisados', value: String(totalOrders || business.monthlyOrders || 0), detail: 'Base operacional atual' },
        { label: 'Ticket médio', value: money(ticket), detail: 'Referência do negócio' },
        { label: 'Eficiência', value: '87%', detail: 'Operação dentro da meta' }
      ],
      columns: [
        { title: 'Indicadores', rows: [
          { title: 'Tempo de preparo', detail: 'Média de 18 minutos', status: 'Saudável' }, { title: 'Pedidos cancelados', detail: '1,8% no período', status: 'Atenção' }, { title: 'Recompra', detail: '32% dos clientes', status: 'Saudável' }
        ] },
        { title: 'Próximas ações', rows: [
          { title: 'Revisar tempo do delivery', detail: 'Pico entre 19h e 21h', status: 'Hoje' }, { title: 'Ativar campanha de recompra', detail: '126 clientes elegíveis', status: 'Oportunidade' }, { title: 'Atualizar itens sem foto', detail: '3 produtos encontrados', status: 'Esta semana' }
        ] }
      ]
    },
    payment: {
      eyebrow: 'Recebimentos', title: 'Pagamento online', description: 'Concilie pagamentos do delivery e acompanhe os valores a receber.', accent: '#218154',
      metrics: [
        { label: 'Recebido hoje', value: money(1842.7), detail: '24 transações aprovadas' },
        { label: 'A receber', value: money(638.4), detail: 'Liquidação em até 2 dias' },
        { label: 'Taxa média', value: '1,72%', detail: 'Pix e cartões' }
      ],
      columns: [{ title: 'Transações recentes', rows: [
        { title: 'Pedido #1051 · Pix', detail: 'Hoje às 23:45', value: money(49.9), status: 'Pago' },
        { title: 'Pedido #1050 · Crédito', detail: 'Hoje às 23:20', value: money(210.6), status: 'Pago' },
        { title: 'Pedido #1049 · Pix', detail: 'Hoje às 23:14', value: money(49.9), status: 'Pago' },
        { title: 'Pedido #1047 · Débito', detail: 'Hoje às 19:38', value: money(78.4), status: 'A conciliar' }
      ] }]
    },
    'salon-settings': {
      eyebrow: 'Atendimento presencial', title: 'Configurações do salão', description: 'Defina mesas, capacidade e regras usadas nos pedidos presenciais.', accent: '#d46b1d',
      metrics: [
        { label: 'Mesas cadastradas', value: '14', detail: '11 livres e 3 ocupadas' },
        { label: 'Capacidade', value: '56', detail: 'Lugares configurados' },
        { label: 'Atendimento médio', value: '52 min', detail: 'Da abertura ao fechamento' }
      ],
      columns: [
        { title: 'Organização das mesas', rows: [
          { title: 'Mesas 1 a 6', detail: '4 lugares por mesa', status: 'Salão principal' }, { title: 'Mesas 7 a 10', detail: '2 lugares por mesa', status: 'Varanda' }, { title: 'Mesas 11 a 14', detail: '6 lugares por mesa', status: 'Famílias' }
        ] },
        { title: 'Regras do atendimento', rows: [
          { title: 'Taxa de serviço', detail: '10% sugeridos no fechamento', status: 'Ativa' }, { title: 'Unir mesas', detail: 'Permitido para o operador', status: 'Ativo' }, { title: 'Tempo de alerta', detail: 'Avisar após 90 minutos', status: 'Configurado' }
        ] }
      ]
    }
  };
}

export function OperationsModulePanel({ module, business, totalOrders, onBack }: { module: OperationsModule; business: Business; totalOrders: number; onBack: () => void }) {
  if (module === 'robot') {
    return <section className="operations-module operations-module-empty"><header><button type="button" onClick={onBack}>‹ Voltar</button><p>Automação</p><h1>Robô</h1></header><div aria-label="Robô ainda vazio" /></section>;
  }

  if (module === 'menu') {
    return <MenuManager business={business} onBack={onBack} />;
  }

  const content = definitions(business, totalOrders)[module];
  return (
    <section className="operations-module" style={{ '--module-accent': content.accent } as CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>‹ Visão geral</button>
        <p>{content.eyebrow}</p>
        <h1>{content.title}</h1>
        <span>{content.description}</span>
      </header>
      <div className="operations-metrics">
        {content.metrics.map((metric) => <article key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.detail}</small></article>)}
      </div>
      <div className={`operations-columns${content.columns.length === 1 ? ' single' : ''}`}>
        {content.columns.map((column) => <section key={column.title}><header><h2>{column.title}</h2><span>{column.rows.length}</span></header><div>{column.rows.map((row) => <article key={`${column.title}-${row.title}`}><i /><div><strong>{row.title}</strong><small>{row.detail}</small></div>{row.value && <b>{row.value}</b>}{row.status && <em>{row.status}</em>}</article>)}</div></section>)}
      </div>
    </section>
  );
}
