import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { api } from '../../services/api/client';
import type { StorefrontAppearance, StorefrontSettings } from '../../types';
import { coverImage, squareImage } from '../../utils/image';
import { CardapioDigitalDialog, enderecoPublico } from '../pdv/CardapioDigitalDialog';

const DEFAULT_HEADLINE = 'Seu pedido, do seu jeito.';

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
  const [linkOpen, setLinkOpen] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings: loaded }) => {
        setSettings(loaded);
        setLook(loaded.appearance ?? {});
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
    try {
      change({ [kind]: kind === 'logo' ? await squareImage(file, { size: 320 }) : await coverImage(file) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível usar essa foto.');
    }
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveStorefrontSettings({ appearance: look });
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
