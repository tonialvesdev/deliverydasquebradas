import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { StorefrontSettings } from '../../types';

/**
 * Simulador do cardápio digital no celular: abre a prévia e, quando há rede local,
 * gera o endereço e o QR Code para testar num aparelho de verdade.
 */
export function useStorefrontPreview(storefront: StorefrontSettings | null) {
  const [isOpen, setIsOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [networks, setNetworks] = useState<{ name: string; address: string; origin: string }[]>([]);
  const [selectedOrigin, setSelectedOrigin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [copied, setCopied] = useState(false);

  // Endereço compartilhável do cardápio.
  const publicUrl = storefront
    ? `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${storefront.slug}`
    : '';
  // A prévia usa a origem atual para continuar funcionando dentro do aplicativo
  // desktop. O link público acima continua sendo o endereço compartilhável.
  const previewUrl = storefront ? `${window.location.origin}/pedido/${storefront.slug}` : '';
  const localUrl = storefront && selectedOrigin ? `${selectedOrigin}/pedido/${storefront.slug}` : '';

  useEffect(() => {
    if (!isOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !storefront) return;
    let active = true;
    setLoading(true);
    setError('');
    setCopied(false);
    api
      .localNetwork()
      .then(({ enabled, networks }) => {
        if (!active) return;
        setNetworks(networks);
        setSelectedOrigin(networks[0]?.origin || '');
        if (!enabled)
          setError(
            'Use o link público, ou, no app desktop no modo “Só neste computador”, marque “Liberar para celulares e tablets no Wi‑Fi da loja” em Conexão (ícone perto do relógio).'
          );
        else if (!networks.length) setError('Não encontramos uma rede local ativa neste computador.');
      })
      .catch((reason) => {
        if (active)
          setError(reason instanceof Error ? reason.message : 'Não foi possível preparar o acesso pelo celular.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [storefront, isOpen]);

  useEffect(() => {
    if (!selectedOrigin || !storefront) {
      setQrCode('');
      return;
    }
    let active = true;
    const localUrl = `${selectedOrigin}/pedido/${storefront.slug}`;
    // A biblioteca do QR Code só é baixada quando alguém abre a prévia no celular.
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(localUrl, {
          width: 240,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: { dark: '#17203A', light: '#FFFFFFFF' }
        })
      )
      .then((value) => {
        if (active) setQrCode(value);
      })
      .catch(() => {
        if (active) setError('Não foi possível gerar o QR Code deste endereço.');
      });
    return () => {
      active = false;
    };
  }, [selectedOrigin, storefront]);

  return {
    isOpen,
    reloadKey,
    networks,
    selectedOrigin,
    loading,
    error,
    qrCode,
    copied,
    publicUrl,
    previewUrl,
    localUrl,
    openPreview: () => setIsOpen(true),
    close: () => setIsOpen(false),
    reload: () => setReloadKey((current) => current + 1),
    selectOrigin: (origin: string) => {
      setSelectedOrigin(origin);
      setCopied(false);
    },
    markCopied: () => setCopied(true)
  };
}
