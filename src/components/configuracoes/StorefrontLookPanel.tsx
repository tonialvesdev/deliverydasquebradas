import { AppVitrinePanel } from './AppVitrinePanel';
import { Icon } from '../Icon';
import { instagramHandle } from '../../utils/instagram';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { api } from '../../services/api/client';
import type { MenuProduct, StorefrontAppearance, StorefrontSettings } from '../../types';
import { ACCEPTED_IMAGE_TYPES } from '../../utils/image';
import { ImageCropDialog } from '../ImageCropDialog';
import { CardapioDigitalDialog, enderecoPublico } from '../pdv/CardapioDigitalDialog';

const DEFAULT_HEADLINE = 'Seu pedido, do seu jeito.';

type HighlightMode = 'off' | 'auto' | 'manual';

/** Lista de produtos escolhidos, na ordem que a loja quer: subir, descer, tirar e acrescentar. */
function ProductPicker({
  products,
  value,
  max,
  onChange,
  emptyText
}: {
  products: MenuProduct[];
  value: string[];
  max: number;
  onChange: (ids: string[]) => void;
  emptyText: string;
}) {
  const chosen = value
    .map((id) => products.find((product) => product.id === id))
    .filter((product): product is MenuProduct => Boolean(product));
  const move = (index: number, delta: -1 | 1) => {
    const next = [...value];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  return (
    <div className="storefront-look-picker">
      {chosen.length ? (
        <ol>
          {chosen.map((product, index) => (
            <li key={product.id}>
              <span>
                {index + 1}. {product.name}
              </span>
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Subir">
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === chosen.length - 1}
                aria-label="Descer"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => onChange(value.filter((id) => id !== product.id))}
                aria-label={`Tirar ${product.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <small>{emptyText}</small>
      )}
      {chosen.length < max && (
        <select
          value=""
          aria-label="Acrescentar produto"
          onChange={(event) => event.target.value && onChange([...value, event.target.value])}
        >
          <option value="">+ Acrescentar produto…</option>
          {products
            .filter((product) => !value.includes(product.id) && product.available)
            .map((product) => (
              <option key={product.id} value={product.id}>
                {product.name} ({product.category})
              </option>
            ))}
        </select>
      )}
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'MP';

/**
 * Configurações → Seu cardápio digital: logo (sem ele, a foto de perfil da conta), capa, título e frase do
 * topo do cardápio, com uma prévia de como o cliente vê. Também mostra o link e o QR Code.
 */
export function StorefrontLookPanel({
  onBack,
  businessName,
  profilePhoto
}: {
  onBack: () => void;
  businessName: string;
  /** Foto de perfil da conta (Conta → Perfil): é o logo enquanto a loja não escolher outro. */
  profilePhoto?: string;
}) {
  const [settings, setSettings] = useState<StorefrontSettings | null>(null);
  const [look, setLook] = useState<StorefrontAppearance>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  // Imagem escolhida esperando o recorte (logo quadrada ou capa larga).
  const [crop, setCrop] = useState<{ kind: 'logo' | 'cover'; source: string } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [products, setProducts] = useState<MenuProduct[]>([]);
  const [highlightMode, setHighlightMode] = useState<HighlightMode>('off');
  const [highlightIds, setHighlightIds] = useState<string[]>([]);
  const [highlightTitle, setHighlightTitle] = useState('');
  const [upsellIds, setUpsellIds] = useState<string[]>([]);
  const logoInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings: loaded, products: loadedProducts }) => {
        setSettings(loaded);
        setLook(loaded.appearance ?? {});
        setProducts(loadedProducts);
        setHighlightMode(loaded.highlights?.mode ?? 'off');
        setHighlightIds(loaded.highlights?.productIds ?? []);
        setHighlightTitle(loaded.highlights?.title ?? '');
        setUpsellIds(loaded.upsell?.productIds ?? []);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o cardápio.'));
  }, []);

  const change = (changes: Partial<StorefrontAppearance>) => {
    setLook((current) => ({ ...current, ...changes }));
    setMessage('');
    setError('');
  };

  const pick = (kind: 'logo' | 'cover') => async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return setError('Escolha uma imagem JPG, PNG ou WebP.');
    if (file.size > 15 * 1024 * 1024) return setError('A foto deve ter no máximo 15 MB.');
    // Antes de ir para a prévia, abre o recorte: a pessoa escolhe a parte da imagem e o zoom.
    const reader = new FileReader();
    reader.onerror = () => setError('Não foi possível abrir essa imagem.');
    reader.onload = () => setCrop({ kind, source: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveStorefrontSettings({
        appearance: look,
        highlights:
          highlightMode === 'off'
            ? // null desliga (undefined seria "manter como está" no servidor).
              (null as unknown as undefined)
            : {
                mode: highlightMode,
                productIds: highlightIds,
                ...(highlightTitle.trim() ? { title: highlightTitle.trim() } : {})
              },
        upsell: { productIds: upsellIds }
      });
      setSettings(saved);
      setLook(saved.appearance ?? {});
      setMessage('Cardápio digital atualizado. Os clientes já veem a nova aparência.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const logo = look.logo || profilePhoto;
  const link = settings ? `${enderecoPublico()}/pedido/${settings.slug}` : '';

  return (
    <section className="operations-module store-tool storefront-look">
      {crop && (
        <ImageCropDialog
          source={crop.source}
          title={crop.kind === 'logo' ? 'Recortar a logo' : 'Recortar a capa'}
          aspect={crop.kind === 'logo' ? 1 : 12 / 5}
          outputWidth={crop.kind === 'logo' ? 320 : 1200}
          round={crop.kind === 'logo'}
          onCancel={() => setCrop(null)}
          onConfirm={(dataUrl) => {
            change({ [crop.kind]: dataUrl });
            setCrop(null);
          }}
        />
      )}
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Configurações</p>
        <h1>Seu cardápio digital</h1>
        <span>
          Logo, capa e o texto do topo do cardápio que o cliente abre pelo link ou QR Code. As fotos dos produtos ficam
          no Gestor de cardápio.
        </span>
      </header>
      <AppVitrinePanel />
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {settings && (
        <div className="storefront-look-grid">
          <div className="store-tool-form storefront-look-form">
            <div className="storefront-look-field">
              <strong>Logo da loja</strong>
              <div className="storefront-look-logo">
                {logo ? <img src={logo} alt="Logo atual" /> : <span>{initials(businessName)}</span>}
                <div>
                  <small>
                    {look.logo
                      ? 'Logo próprio do cardápio.'
                      : profilePhoto
                        ? 'Usando a foto de perfil da conta (Conta → Perfil).'
                        : 'Sem foto: o cardápio mostra as iniciais da loja.'}
                  </small>
                  <div className="storefront-look-buttons">
                    <button type="button" onClick={() => logoInput.current?.click()}>
                      {look.logo ? 'Trocar logo' : 'Enviar logo'}
                    </button>
                    {look.logo && (
                      <button type="button" onClick={() => change({ logo: undefined })}>
                        {profilePhoto ? 'Usar a foto de perfil' : 'Remover'}
                      </button>
                    )}
                  </div>
                </div>
                <input
                  ref={logoInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={pick('logo')}
                />
              </div>
            </div>
            <div className="storefront-look-field">
              <strong>Capa</strong>
              <small>Uma foto larga da loja ou dos pratos, no topo do cardápio. Opcional.</small>
              <div className="storefront-look-buttons">
                <button type="button" onClick={() => coverInput.current?.click()}>
                  {look.cover ? 'Trocar capa' : 'Enviar capa'}
                </button>
                {look.cover && (
                  <button type="button" onClick={() => change({ cover: undefined })}>
                    Tirar a capa
                  </button>
                )}
              </div>
              <input
                ref={coverInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={pick('cover')}
              />
            </div>
            <label className="storefront-look-field">
              <strong>Título</strong>
              <input
                value={look.headline ?? ''}
                maxLength={60}
                placeholder={DEFAULT_HEADLINE}
                onChange={(event) => change({ headline: event.target.value })}
              />
            </label>
            <label className="storefront-look-field">
              <strong>Frase abaixo do título</strong>
              <input
                value={look.tagline ?? ''}
                maxLength={160}
                placeholder="Ex.: A melhor pizza de forno a lenha do bairro"
                onChange={(event) => change({ tagline: event.target.value })}
              />
            </label>
            <label className="storefront-look-field">
              <strong>Instagram da loja</strong>
              <input
                value={look.instagram ?? ''}
                maxLength={80}
                placeholder="@sualoja"
                autoComplete="off"
                onChange={(event) => change({ instagram: event.target.value })}
              />
              <small>
                {look.instagram?.trim() && !instagramHandle(look.instagram)
                  ? 'Confira: use só o nome de usuário, como @sualoja.'
                  : 'Aparece como um ícone no topo do cardápio; o cliente toca e abre o seu perfil.'}
              </small>
            </label>
            <div className="storefront-look-section">
              <h2>Organização do cardápio</h2>
              <small>
                A ordem das categorias e dos produtos você muda no Gestor de cardápio, arrastando. Aqui ficam os
                destaques do topo e as sugestões do carrinho.
              </small>
            </div>
            <div className="storefront-look-field">
              <strong>Destaques no topo</strong>
              <div className="storefront-look-modes" role="radiogroup" aria-label="Destaques no topo">
                {(
                  [
                    ['off', 'Sem destaques'],
                    ['auto', 'Mais pedidos (automático)'],
                    ['manual', 'Escolher os produtos']
                  ] as [HighlightMode, string][]
                ).map(([mode, label]) => (
                  <label key={mode} className={highlightMode === mode ? 'active' : ''}>
                    <input
                      type="radio"
                      name="destaques"
                      checked={highlightMode === mode}
                      onChange={() => {
                        setHighlightMode(mode);
                        setMessage('');
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {highlightMode === 'auto' && (
                <small>
                  Os produtos que mais saíram nos últimos 30 dias, atualizados sozinhos. Aparecem quando houver pelo
                  menos 3 produtos vendidos.
                </small>
              )}
              {highlightMode === 'manual' && (
                <ProductPicker
                  products={products}
                  value={highlightIds}
                  max={12}
                  onChange={setHighlightIds}
                  emptyText="Escolha os produtos e a ordem em que aparecem."
                />
              )}
              {highlightMode !== 'off' && (
                <input
                  value={highlightTitle}
                  maxLength={40}
                  placeholder={highlightMode === 'auto' ? 'Título: Mais pedidos' : 'Título: Destaques'}
                  aria-label="Título dos destaques"
                  onChange={(event) => setHighlightTitle(event.target.value)}
                />
              )}
            </div>
            <div className="storefront-look-field">
              <strong>Peça também (no carrinho)</strong>
              <small>Sugestões que aparecem no carrinho antes de fechar o pedido: bebida, sobremesa, porção…</small>
              <ProductPicker
                products={products}
                value={upsellIds}
                max={8}
                onChange={setUpsellIds}
                emptyText="Nenhuma sugestão. Escolha até 8 produtos."
              />
            </div>
            <div className="store-tool-actions">
              <button type="button" onClick={() => setLinkOpen(true)}>
                Link e QR Code
              </button>
              <a href={link} target="_blank" rel="noopener noreferrer">
                Abrir cardápio
              </a>
              <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>
          <div className="storefront-look-preview" aria-label="Prévia do topo do cardápio">
            <small>Prévia</small>
            <div className={`storefront-look-hero${look.cover ? ' has-cover' : ''}`}>
              {look.cover && <img className="storefront-look-cover" src={look.cover} alt="" />}
              <div className="storefront-look-brand">
                {logo ? <img src={logo} alt="" /> : <span>{initials(businessName)}</span>}
                <div>
                  <small>Pedido direto</small>
                  <strong>{businessName}</strong>
                </div>
                {instagramHandle(look.instagram) && (
                  <b className="storefront-instagram">
                    <Icon name="instagram" />@{instagramHandle(look.instagram)}
                  </b>
                )}
              </div>
              <h2>{look.headline?.trim() || DEFAULT_HEADLINE}</h2>
              <p>{look.tagline?.trim() || `Cardápio de ${businessName}`}</p>
            </div>
          </div>
        </div>
      )}
      {linkOpen && settings && (
        <CardapioDigitalDialog slug={settings.slug} loja={businessName} onClose={() => setLinkOpen(false)} />
      )}
    </section>
  );
}
