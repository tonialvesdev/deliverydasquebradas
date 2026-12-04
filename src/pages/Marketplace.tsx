import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { lookupCep } from '../hooks/useDeliveryQuote';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api/client';
import { ThemeToggle } from '../components/ThemeToggle';
import {
  arrangeStores,
  categoryLabel,
  etaLabel,
  favoriteSlugs,
  feeLabel,
  isMarketplaceCategory,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_FILTERS,
  MARKETPLACE_SORTS,
  saveAddress,
  savedAddress,
  savedOrders,
  storeMatches,
  toggleFavorite,
  type MarketplaceBanner,
  type MarketplaceCategoryId,
  type MarketplaceDish,
  type MarketplaceFilter,
  type MarketplaceSort,
  type MarketplaceStore,
  type SavedAddress
} from '../utils/marketplace';
import { Icone, IconeCategoria } from '../components/marketplace/IconesMk';
import { useIconeDoCliente } from '../hooks/useIconeDoCliente';
import { EntradaCliente } from '../components/marketplace/EntradaCliente';
import { contaCliente, useClienteConta, type ClienteConta } from '../services/contaCliente';
import './marketplace.css';

const formatCurrency = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const linkDaLoja = (slug: string) => `/pedido/${encodeURIComponent(slug)}?via=app`;

/** Banner da casa enquanto o administrador não cadastra os dele. */
const BANNERS_PADRAO: MarketplaceBanner[] = [
  {
    id: 'casa-1',
    title: 'A quebrada tem sabor',
    text: 'Lanche, pizza, açaí e marmita das lojas do seu bairro.',
    tone: 'amarelo'
  },
  {
    id: 'casa-2',
    title: 'Acompanhe até a porta',
    text: 'Veja cada etapa do pedido e fale com a loja pelo chat.',
    tone: 'vermelho'
  }
];

function Estrelas({ store }: { store: Pick<MarketplaceStore, 'rating' | 'ratingCount'> }) {
  if (store.rating === null) return <span className="mk-novo">Novo</span>;
  return (
    <span className="mk-nota" title={`${store.ratingCount} avaliação(ões)`}>
      <span aria-hidden="true">★</span> {store.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}
    </span>
  );
}

function CartaoLoja({
  store,
  favorita,
  onFavoritar,
  compacto = false
}: {
  store: MarketplaceStore;
  favorita: boolean;
  onFavoritar: (slug: string) => void;
  compacto?: boolean;
}) {
  const fechada = !store.open;
  const naoEntrega = store.deliversHere === false;
  return (
    <article className={`mk-card${compacto ? ' is-compact' : ''}${fechada ? ' is-closed' : ''}`}>
      <Link to={linkDaLoja(store.slug)} className="mk-card-link" aria-label={`Abrir ${store.name}`}>
        <span className="mk-card-logo">
          {store.logo ? (
            <img src={store.logo} alt="" loading="lazy" />
          ) : (
            <IconeCategoria id={store.category} tamanho={26} />
          )}
        </span>
        <span className="mk-card-body">
          <strong>{store.name}</strong>
          <span className="mk-card-line">
            <Estrelas store={store} />
            <span>{categoryLabel(store.category)}</span>
            {store.distanceKm !== undefined && <span>{store.distanceKm.toLocaleString('pt-BR')} km</span>}
          </span>
          <span className="mk-card-line">
            {fechada ? (
              <span className="mk-fechada">
                {store.schedulable ? 'Fechada · agende' : 'Fechada'}
                {store.openingText ? ` · ${store.openingText}` : ''}
              </span>
            ) : (
              <>
                <span>{etaLabel(store.etaMinutes)}</span>
                <span className={store.deliveryFee === 0 ? 'mk-gratis' : undefined}>
                  {naoEntrega ? (store.pickup ? 'Só retirada no seu endereço' : 'Não entrega aqui') : feeLabel(store)}
                </span>
              </>
            )}
          </span>
          {(store.coupon || store.promo) && (
            <span className="mk-card-tags">
              {store.coupon && <em className="mk-tag-cupom">{store.coupon}</em>}
              {store.promo && <em className="mk-tag-promo">Promoção</em>}
            </span>
          )}
        </span>
      </Link>
      <button
        type="button"
        className={`mk-fav${favorita ? ' is-on' : ''}`}
        aria-pressed={favorita}
        aria-label={favorita ? `Tirar ${store.name} dos favoritos` : `Favoritar ${store.name}`}
        onClick={() => onFavoritar(store.slug)}
      >
        <Icone nome="favoritos" tamanho={20} />
      </button>
    </article>
  );
}

/** Janela do endereço: CEP (completa a rua sozinho) e número, ou a localização do celular. */
function JanelaEndereco({
  atual,
  onSalvar,
  onFechar
}: {
  atual: SavedAddress | null;
  onSalvar: (a: SavedAddress) => void;
  onFechar: () => void;
}) {
  const [cep, setCep] = useState(atual?.cep ?? '');
  const [rua, setRua] = useState(atual?.street ?? '');
  const [numero, setNumero] = useState(atual?.number ?? '');
  const [bairro, setBairro] = useState(atual?.neighborhood ?? '');
  const [cidade, setCidade] = useState(atual?.city ?? '');
  const [uf, setUf] = useState(atual?.state ?? '');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /** Ponto do GPS: com ele, o endereço preenchido não precisa ir ao mapa de novo. */
  const [gps, setGps] = useState<[number, number] | null>(null);
  const caixa = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = caixa.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);

  const buscarCep = async (valor: string) => {
    const digitos = valor.replace(/\D/g, '');
    if (digitos.length !== 8) return;
    try {
      const dados = await lookupCep(digitos);
      setRua(dados.street);
      setBairro(dados.neighborhood);
      setCidade(dados.city);
      setUf(dados.state);
      setAviso('');
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : 'Não foi possível consultar o CEP. Preencha a rua e a cidade.');
    }
  };

  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    if (!gps && !cidade.trim() && cep.replace(/\D/g, '').length !== 8) return setAviso('Informe o CEP.');
    setOcupado(true);
    setAviso('');
    const endereco: SavedAddress = {
      label: [rua, numero].filter(Boolean).join(', ') || bairro || cidade,
      cep: cep.replace(/\D/g, ''),
      street: rua.trim(),
      number: numero.trim(),
      neighborhood: bairro.trim(),
      city: cidade.trim(),
      state: uf.trim()
    };
    if (gps) {
      setOcupado(false);
      return onSalvar({
        ...endereco,
        label: endereco.label || 'Minha localização',
        latitude: gps[0],
        longitude: gps[1]
      });
    }
    try {
      const ponto = await api.marketplaceLocate({
        cep: endereco.cep,
        street: endereco.street,
        number: endereco.number,
        neighborhood: endereco.neighborhood,
        city: endereco.city,
        state: endereco.state
      });
      onSalvar({ ...endereco, latitude: ponto.latitude, longitude: ponto.longitude });
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível achar o endereço.');
    } finally {
      setOcupado(false);
    }
  };

  const usarLocalizacao = () => {
    if (!navigator.geolocation) return setAviso('Este aparelho não informa a localização. Digite o CEP.');
    setOcupado(true);
    setAviso('');
    navigator.geolocation.getCurrentPosition(
      async (posicao) => {
        const ponto: [number, number] = [posicao.coords.latitude, posicao.coords.longitude];
        const achado = await api.marketplaceReverse(ponto).catch(() => null);
        setOcupado(false);
        setGps(ponto);
        if (!achado?.street && !achado?.city) {
          // Sem o nome da rua: guarda só o ponto (já dá para ver quem entrega aqui).
          return onSalvar({
            label: 'Minha localização',
            cep: '',
            street: '',
            number: '',
            neighborhood: '',
            city: '',
            state: '',
            latitude: ponto[0],
            longitude: ponto[1]
          });
        }
        setCep(achado.cep ? achado.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '');
        setRua(achado.street);
        setNumero(achado.number);
        setBairro(achado.neighborhood);
        setCidade(achado.city);
        setUf(achado.state);
        setAviso('Achamos você aqui. Confira o número e toque em Salvar endereço.');
      },
      (falha) => {
        setOcupado(false);
        setAviso(
          falha.code === falha.PERMISSION_DENIED
            ? 'A localização está bloqueada para este site. Libere nas permissões do navegador ou digite o CEP.'
            : 'Não deu para pegar a localização agora. Tente de novo ou digite o CEP.'
        );
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
    );
  };

  return (
    <dialog ref={caixa} className="mk-dialog" onClose={onFechar} aria-labelledby="mk-end-titulo">
      <form onSubmit={salvar}>
        <h2 id="mk-end-titulo">Onde você está?</h2>
        <p className="mk-dialog-lead">Assim mostramos quem entrega no seu endereço e quanto custa a entrega.</p>
        <button type="button" className="mk-btn ghost" onClick={usarLocalizacao} disabled={ocupado}>
          <Icone nome="local" tamanho={18} />
          {ocupado ? 'Buscando sua localização…' : 'Usar minha localização'}
        </button>
        <div className="mk-campos">
          <label className="mk-c3">
            CEP
            <input
              inputMode="numeric"
              autoComplete="postal-code"
              value={cep}
              maxLength={9}
              onChange={(event) => {
                setCep(event.target.value);
                void buscarCep(event.target.value);
              }}
              placeholder="00000-000"
            />
          </label>
          <label className="mk-c6">
            Rua
            <input value={rua} onChange={(event) => setRua(event.target.value)} autoComplete="address-line1" />
          </label>
          <label className="mk-c2">
            Número
            <input value={numero} onChange={(event) => setNumero(event.target.value)} inputMode="numeric" />
          </label>
          <label className="mk-c4">
            Bairro
            <input value={bairro} onChange={(event) => setBairro(event.target.value)} />
          </label>
          <label className="mk-c4">
            Cidade
            <input value={cidade} onChange={(event) => setCidade(event.target.value)} autoComplete="address-level2" />
          </label>
          <label className="mk-c2">
            UF
            <input value={uf} maxLength={2} onChange={(event) => setUf(event.target.value.toUpperCase())} />
          </label>
        </div>
        {aviso && (
          <p className="mk-aviso" role="alert">
            {aviso}
          </p>
        )}
        <div className="mk-dialog-acoes">
          <button type="button" className="mk-btn ghost" onClick={() => caixa.current?.close()}>
            Cancelar
          </button>
          <button type="submit" className="mk-btn" disabled={ocupado}>
            {ocupado ? 'Procurando…' : 'Salvar endereço'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

type Aba = 'inicio' | 'pedidos' | 'favoritos';

/**
 * App Delivery das Quebradas: todas as lojas num lugar só. O cliente escolhe a loja e cai no cardápio dela
 * (com ?via=app, para voltar e para o pedido contar como do app).
 */
export function Marketplace() {
  const cliente = useClienteConta();
  useIconeDoCliente();
  useEffect(() => {
    document.title = cliente ? 'Delivery das Quebradas · Peça agora' : 'Entrar · Delivery das Quebradas';
  }, [cliente]);
  // Para pedir é preciso ter conta: sem sessão, a entrada (entrar ou criar conta) vem antes das lojas.
  if (!cliente) return <EntradaCliente />;
  return <MarketplaceApp cliente={cliente} />;
}

function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '?';
}

/** Minha conta: dados, sair e excluir a conta. */
function ContaDialog({ cliente, onFechar }: { cliente: ClienteConta; onFechar: () => void }) {
  const caixa = useRef<HTMLDialogElement | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    const dialog = caixa.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);
  const celular = cliente.celular.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
  return (
    <dialog ref={caixa} className="mk-dialog mk-conta-dialog" onClose={onFechar} aria-labelledby="mk-conta-titulo">
      <div className="mk-conta-topo">
        <span className="mk-conta-avatar" aria-hidden="true">
          {iniciais(cliente.nome)}
        </span>
        <div>
          <h2 id="mk-conta-titulo">{cliente.nome}</h2>
          <p>{cliente.email}</p>
          <p>{celular}</p>
        </div>
      </div>
      {aviso && (
        <p className="mk-aviso" role="alert">
          {aviso}
        </p>
      )}
      {excluindo ? (
        <div className="mk-conta-excluir">
          <p>
            Excluir a conta apaga seu nome, e-mail e celular do app. Os pedidos já feitos continuam com as lojas. Não dá
            para desfazer.
          </p>
          <div className="mk-dialog-acoes">
            <button type="button" className="mk-btn ghost" onClick={() => setExcluindo(false)}>
              Manter conta
            </button>
            <button
              type="button"
              className="mk-btn perigo"
              onClick={() =>
                void contaCliente
                  .excluir()
                  .catch((erro: Error) => setAviso(erro.message || 'Não foi possível excluir.'))
              }
            >
              Excluir de vez
            </button>
          </div>
        </div>
      ) : (
        <div className="mk-dialog-acoes">
          <button type="button" className="mk-btn ghost" onClick={() => setExcluindo(true)}>
            Excluir conta
          </button>
          <button type="button" className="mk-btn ghost" onClick={() => contaCliente.sair()}>
            Sair
          </button>
          <button type="button" className="mk-btn" onClick={() => caixa.current?.close()}>
            Fechar
          </button>
        </div>
      )}
    </dialog>
  );
}

function MarketplaceApp({ cliente }: { cliente: ClienteConta }) {
  const [contaAberta, setContaAberta] = useState(false);
  const [params, setParams] = useSearchParams();
  const [lojas, setLojas] = useState<MarketplaceStore[] | null>(null);
  const [banners, setBanners] = useState<MarketplaceBanner[]>([]);
  const [erro, setErro] = useState('');
  const [endereco, setEndereco] = useState<SavedAddress | null>(() => savedAddress());
  const [editandoEndereco, setEditandoEndereco] = useState(false);
  const [favoritas, setFavoritas] = useState<string[]>(() => favoriteSlugs());
  const [busca, setBusca] = useState(params.get('busca') ?? '');
  const [pratos, setPratos] = useState<MarketplaceDish[]>([]);
  const [filtros, setFiltros] = useState<MarketplaceFilter[]>([]);
  const [ordem, setOrdem] = useState<MarketplaceSort>('relevancia');
  const [aba, setAba] = useState<Aba>(params.get('aba') === 'pedidos' ? 'pedidos' : 'inicio');
  const campoBusca = useRef<HTMLInputElement | null>(null);
  const categoriaParam = params.get('categoria');
  const categoria: MarketplaceCategoryId | null = isMarketplaceCategory(categoriaParam) ? categoriaParam : null;
  const pedidos = useMemo(() => savedOrders(), [aba]);

  const ponto = useMemo<[number, number] | undefined>(
    () =>
      endereco?.latitude !== undefined && endereco.longitude !== undefined
        ? [endereco.latitude, endereco.longitude]
        : undefined,
    [endereco]
  );

  const carregar = useCallback(async () => {
    try {
      const resposta = await api.marketplaceStores(ponto);
      setLojas(resposta.stores);
      setBanners(resposta.banners);
      setErro('');
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar as lojas.');
    }
  }, [ponto]);

  useEffect(() => {
    void carregar();
    // As lojas abrem e fecham: a lista se atualiza sozinha a cada minuto.
    const timer = window.setInterval(() => void carregar(), 60_000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  // Pratos de todas as lojas, enquanto digita (espera parar de digitar).
  useEffect(() => {
    const termo = busca.trim();
    if (termo.length < 2) {
      setPratos([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .marketplaceSearch(termo)
        .then((resposta) => setPratos(resposta.dishes))
        .catch(() => setPratos([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [busca]);

  const escolherCategoria = (id: MarketplaceCategoryId | null) => {
    const next = new URLSearchParams(params);
    if (id && id !== categoria) next.set('categoria', id);
    else next.delete('categoria');
    setParams(next, { replace: true });
  };
  const alternarFiltro = (id: MarketplaceFilter) =>
    setFiltros((atuais) => (atuais.includes(id) ? atuais.filter((item) => item !== id) : [...atuais, id]));
  const favoritar = (slug: string) => setFavoritas(toggleFavorite(slug));

  const lista = useMemo(
    () => arrangeStores(lojas ?? [], { category: categoria, query: busca, filters: filtros, sort: ordem }),
    [lojas, categoria, busca, filtros, ordem]
  );
  const buscando = busca.trim().length > 0;
  const semFiltro = !buscando && !categoria && filtros.length === 0;
  const famosas = useMemo(
    () =>
      arrangeStores(
        (lojas ?? []).filter((loja) => loja.featured),
        {}
      ).slice(0, 10),
    [lojas]
  );
  const minhasFavoritas = useMemo(
    () =>
      arrangeStores(
        (lojas ?? []).filter((loja) => favoritas.includes(loja.slug)),
        {}
      ),
    [lojas, favoritas]
  );
  const bannersVisiveis = banners.length ? banners : BANNERS_PADRAO;
  const abertas = (lojas ?? []).filter((loja) => loja.open).length;

  return (
    <div className="mk">
      <header className="mk-top">
        <Link to="/" className="mk-marca" aria-label="Delivery das Quebradas, página inicial">
          <img className="mk-marca-icone" src="/cliente-192.png?v=2" alt="" width={34} height={34} />
          <span>
            Delivery <b>das Quebradas</b>
          </span>
        </Link>
        <button type="button" className="mk-endereco" onClick={() => setEditandoEndereco(true)}>
          <small>{endereco ? 'Entregar em' : 'Onde você está?'}</small>
          <span>
            {endereco ? endereco.label : 'Informe seu endereço'} <Icone nome="baixo" tamanho={16} />
          </span>
        </button>
        <form
          className="mk-busca"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setAba('inicio');
          }}
        >
          <Icone nome="busca" tamanho={18} />
          <input
            ref={campoBusca}
            type="search"
            value={busca}
            onChange={(event) => {
              setBusca(event.target.value);
              setAba('inicio');
            }}
            placeholder="Busque loja ou prato"
            aria-label="Buscar lojas e pratos"
          />
        </form>
        <div className="mk-top-fim">
          <button type="button" className="mk-link-pedidos" onClick={() => setAba('pedidos')}>
            Meus pedidos{pedidos.length ? ` (${pedidos.length})` : ''}
          </button>
          <ThemeToggle />
          <button
            type="button"
            className="mk-conta"
            onClick={() => setContaAberta(true)}
            aria-label={`Minha conta (${cliente.nome})`}
            title={cliente.nome}
          >
            {iniciais(cliente.nome)}
          </button>
        </div>
      </header>
      {contaAberta && <ContaDialog cliente={cliente} onFechar={() => setContaAberta(false)} />}

      <main className="mk-main">
        {erro && (
          <p className="mk-aviso" role="alert">
            {erro}{' '}
            <button type="button" className="mk-link" onClick={() => void carregar()}>
              Tentar de novo
            </button>
          </p>
        )}

        {aba === 'pedidos' ? (
          <section aria-labelledby="mk-pedidos-titulo">
            <h1 id="mk-pedidos-titulo" className="mk-h1">
              Meus pedidos
            </h1>
            {pedidos.length === 0 ? (
              <div className="mk-vazio">
                <p>Você ainda não fez pedidos neste aparelho.</p>
                <button type="button" className="mk-btn" onClick={() => setAba('inicio')}>
                  Ver lojas
                </button>
              </div>
            ) : (
              <ul className="mk-pedidos">
                {pedidos.map((pedido) => (
                  <li key={pedido.token}>
                    <div>
                      <strong>{pedido.storeName}</strong>
                      <span>
                        Pedido nº {pedido.orderNumber} ·{' '}
                        {new Date(pedido.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} ·{' '}
                        {formatCurrency(pedido.total)}
                      </span>
                    </div>
                    <div className="mk-pedido-acoes">
                      <Link className="mk-btn ghost" to={`/pedido/status/${pedido.token}`}>
                        Acompanhar
                      </Link>
                      <Link
                        className="mk-btn"
                        to={`/pedido/${encodeURIComponent(pedido.slug)}?via=app&repetir=${pedido.token}`}
                      >
                        Pedir de novo
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mk-nota-rodape">Os pedidos ficam guardados só neste aparelho.</p>
          </section>
        ) : aba === 'favoritos' ? (
          <section aria-labelledby="mk-fav-titulo">
            <h1 id="mk-fav-titulo" className="mk-h1">
              Favoritos
            </h1>
            {minhasFavoritas.length === 0 ? (
              <div className="mk-vazio">
                <p>Toque no coração de uma loja para guardar aqui.</p>
              </div>
            ) : (
              <div className="mk-grade">
                {minhasFavoritas.map((loja) => (
                  <CartaoLoja key={loja.slug} store={loja} favorita onFavoritar={favoritar} />
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            {!buscando && (
              <>
                <div className="mk-banners" aria-label="Destaques">
                  {bannersVisiveis.map((banner) => {
                    const conteudo = (
                      <>
                        <strong>{banner.title}</strong>
                        {banner.text && <span>{banner.text}</span>}
                      </>
                    );
                    return banner.slug ? (
                      <Link key={banner.id} to={linkDaLoja(banner.slug)} className={`mk-banner is-${banner.tone}`}>
                        {conteudo}
                      </Link>
                    ) : (
                      <div key={banner.id} className={`mk-banner is-${banner.tone}`}>
                        {conteudo}
                      </div>
                    );
                  })}
                </div>
                <nav className="mk-categorias" aria-label="Categorias">
                  {MARKETPLACE_CATEGORIES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={categoria === item.id ? 'is-on' : undefined}
                      aria-pressed={categoria === item.id}
                      onClick={() => escolherCategoria(item.id)}
                    >
                      <span className="mk-cat-icone">
                        <IconeCategoria id={item.id} />
                      </span>
                      {item.label}
                    </button>
                  ))}
                </nav>
              </>
            )}

            <div className="mk-filtros">
              <div className="mk-chips" role="group" aria-label="Filtros">
                {MARKETPLACE_FILTERS.map((filtro) => (
                  <button
                    key={filtro.id}
                    type="button"
                    className={filtros.includes(filtro.id) ? 'is-on' : undefined}
                    aria-pressed={filtros.includes(filtro.id)}
                    onClick={() => alternarFiltro(filtro.id)}
                  >
                    {filtro.label}
                  </button>
                ))}
              </div>
              <label className="mk-ordem">
                <span>Ordenar</span>
                <select value={ordem} onChange={(event) => setOrdem(event.target.value as MarketplaceSort)}>
                  {MARKETPLACE_SORTS.filter((item) => item.id !== 'perto' || ponto).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {buscando && pratos.length > 0 && (
              <section className="mk-secao" aria-labelledby="mk-pratos-titulo">
                <h2 id="mk-pratos-titulo">Pratos</h2>
                <div className="mk-pratos">
                  {pratos.map((prato) => (
                    <Link key={`${prato.slug}-${prato.productId}`} to={linkDaLoja(prato.slug)} className="mk-prato">
                      {prato.image ? (
                        <img src={prato.image} alt="" loading="lazy" />
                      ) : (
                        <span className="mk-prato-sem-foto">
                          <Icone nome="prato" />
                        </span>
                      )}
                      <span>
                        <strong>{prato.name}</strong>
                        <small>
                          {prato.storeName}
                          {!prato.storeOpen && ' · fechada'}
                        </small>
                        <b>{formatCurrency(prato.price)}</b>
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {semFiltro && minhasFavoritas.length > 0 && (
              <section className="mk-secao" aria-labelledby="mk-suas-titulo">
                <h2 id="mk-suas-titulo">Suas favoritas</h2>
                <div className="mk-carrossel">
                  {minhasFavoritas.map((loja) => (
                    <CartaoLoja key={loja.slug} store={loja} favorita onFavoritar={favoritar} compacto />
                  ))}
                </div>
              </section>
            )}

            {semFiltro && famosas.length > 0 && (
              <section className="mk-secao" aria-labelledby="mk-famosas-titulo">
                <h2 id="mk-famosas-titulo">Famosos na quebrada</h2>
                <div className="mk-carrossel">
                  {famosas.map((loja) => (
                    <CartaoLoja
                      key={loja.slug}
                      store={loja}
                      favorita={favoritas.includes(loja.slug)}
                      onFavoritar={favoritar}
                      compacto
                    />
                  ))}
                </div>
              </section>
            )}

            <section className="mk-secao" aria-labelledby="mk-lojas-titulo">
              <h2 id="mk-lojas-titulo">
                {buscando
                  ? `Lojas para "${busca.trim()}"`
                  : categoria
                    ? categoryLabel(categoria)
                    : ponto
                      ? 'Lojas perto de você'
                      : 'Lojas'}
                {lojas && !buscando && !categoria && <small> · {abertas} aberta(s) agora</small>}
              </h2>
              {lojas === null && !erro ? (
                <div className="mk-grade" aria-busy="true">
                  {Array.from({ length: 6 }, (_, k) => (
                    <div key={k} className="mk-card is-loading" />
                  ))}
                </div>
              ) : lista.length === 0 ? (
                <div className="mk-vazio">
                  <p>
                    {lojas?.length
                      ? 'Nenhuma loja com esses filtros. Tente tirar algum.'
                      : 'As lojas da sua quebrada estão chegando. Volte em breve!'}
                  </p>
                  {(filtros.length > 0 || categoria || buscando) && (
                    <button
                      type="button"
                      className="mk-btn ghost"
                      onClick={() => {
                        setFiltros([]);
                        setBusca('');
                        escolherCategoria(null);
                      }}
                    >
                      Limpar filtros
                    </button>
                  )}
                </div>
              ) : (
                <div className="mk-grade">
                  {lista.map((loja) => (
                    <CartaoLoja
                      key={loja.slug}
                      store={loja}
                      favorita={favoritas.includes(loja.slug)}
                      onFavoritar={favoritar}
                    />
                  ))}
                </div>
              )}
              {buscando &&
                lista.length === 0 &&
                pratos.length === 0 &&
                lojas &&
                lojas.some((loja) => storeMatches(loja, '')) && (
                  <p className="mk-nota-rodape">Dica: busque pelo nome do prato, como "x-bacon" ou "açaí 500".</p>
                )}
            </section>
          </>
        )}
      </main>

      <nav className="mk-abas" aria-label="Navegação do app">
        <button type="button" className={aba === 'inicio' ? 'is-on' : undefined} onClick={() => setAba('inicio')}>
          <Icone nome="inicio" />
          Início
        </button>
        <button
          type="button"
          onClick={() => {
            setAba('inicio');
            window.scrollTo({ top: 0 });
            campoBusca.current?.focus();
          }}
        >
          <Icone nome="busca" />
          Buscar
        </button>
        <button type="button" className={aba === 'favoritos' ? 'is-on' : undefined} onClick={() => setAba('favoritos')}>
          <Icone nome="favoritos" />
          Favoritos
        </button>
        <button type="button" className={aba === 'pedidos' ? 'is-on' : undefined} onClick={() => setAba('pedidos')}>
          <Icone nome="pedidos" />
          Pedidos
        </button>
      </nav>

      {editandoEndereco && (
        <JanelaEndereco
          atual={endereco}
          onFechar={() => setEditandoEndereco(false)}
          onSalvar={(novo) => {
            saveAddress(novo);
            setEndereco(novo);
            setEditandoEndereco(false);
          }}
        />
      )}
    </div>
  );
}
