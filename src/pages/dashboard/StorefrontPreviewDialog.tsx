import { createPortal } from 'react-dom';
import type { useStorefrontPreview } from './useStorefrontPreview';
import { Icon } from '../../components/Icon';

/** Janela com a prévia do cardápio num celular e o QR Code para abrir no aparelho real. */
export function StorefrontPreviewDialog({ preview }: { preview: ReturnType<typeof useStorefrontPreview> }) {
  const {
    isOpen,
    reloadKey,
    networks: localNetworks,
    selectedOrigin: selectedLocalOrigin,
    loading: localNetworkLoading,
    error: localNetworkError,
    qrCode: localQrCode,
    copied: localLinkCopied,
    publicUrl,
    previewUrl,
    localUrl: localStorefrontUrl
  } = preview;
  if (!isOpen || !previewUrl) return null;

  return createPortal(
    <div
      className="storefront-preview-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) preview.close();
      }}
    >
      <section
        className="storefront-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="storefront-preview-title"
      >
        <header>
          <div>
            <strong id="storefront-preview-title">Simulador do celular</strong>
            <span>Use o mouse para navegar, adicionar itens e testar o pedido.</span>
          </div>
          <div>
            <button type="button" className="storefront-preview-reload" onClick={preview.reload}>
              Recarregar
            </button>
            <a href={publicUrl} target="_blank" rel="noreferrer">
              Abrir link público
            </a>
            <button type="button" aria-label="Fechar simulador" onClick={preview.close}>
              ×
            </button>
          </div>
        </header>
        <div className="storefront-phone-stage">
          <div className="storefront-phone-preview">
            <div className="storefront-phone-frame">
              <span className="storefront-phone-speaker" aria-hidden="true" />
              <iframe key={reloadKey} src={previewUrl} title="Simulador interativo do cardápio digital no celular" />
            </div>
            <p>
              <i aria-hidden="true" /> Prévia interativa em tela de celular
            </p>
          </div>
          <aside className="storefront-lan-test" aria-label="Testar no celular real">
            <header>
              <span aria-hidden="true">
                <Icon name="wifi" />
              </span>
              <div>
                <strong>Testar no celular real</strong>
                <small>Disponível enquanto este aplicativo estiver aberto</small>
              </div>
            </header>
            {localNetworkLoading && (
              <div className="storefront-lan-loading">
                <i /> Preparando acesso local…
              </div>
            )}
            {!localNetworkLoading && localNetworkError && (
              <div className="storefront-lan-error">
                <strong>Acesso local indisponível</strong>
                <span>{localNetworkError}</span>
              </div>
            )}
            {!localNetworkLoading && localStorefrontUrl && (
              <>
                <div className="storefront-qr-shell">
                  {localQrCode ? (
                    <img src={localQrCode} alt="QR Code para abrir o cardápio no celular" />
                  ) : (
                    <span>Gerando QR Code…</span>
                  )}
                </div>
                <strong className="storefront-lan-address">{localStorefrontUrl}</strong>
                {localNetworks.length > 1 && (
                  <label className="storefront-network-select">
                    <span>Rede do computador</span>
                    <select
                      value={selectedLocalOrigin}
                      onChange={(event) => {
                        preview.selectOrigin(event.target.value);
                      }}
                    >
                      {localNetworks.map((network) => (
                        <option value={network.origin} key={`${network.name}-${network.address}`}>
                          {network.name} · {network.address}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  className="storefront-copy-local"
                  onClick={() => {
                    void navigator.clipboard.writeText(localStorefrontUrl).then(preview.markCopied);
                  }}
                >
                  {localLinkCopied ? 'Endereço copiado' : 'Copiar endereço local'}
                </button>
                <ol>
                  <li>Conecte o celular ao mesmo Wi‑Fi do computador.</li>
                  <li>Leia o QR Code com a câmera do celular.</li>
                  <li>Se o Windows perguntar, permita o acesso em redes privadas.</li>
                </ol>
                <p>Este endereço não funciona fora da sua rede Wi‑Fi.</p>
              </>
            )}
          </aside>
        </div>
      </section>
    </div>,
    document.body
  );
}
