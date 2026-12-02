import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api/client';
import type { StorefrontDelivery, StorefrontSettings } from '../../types';
import { openingStatus } from '../../utils/horario';
import { Icon } from '../Icon';
import { CardapioDigitalDialog } from '../pdv/CardapioDigitalDialog';
import { storeState } from './gestor';

/**
 * Selo da loja no topo do gestor (aberta, pausada, fechada) que abre as verificações: conexão, cardápio no ar,
 * horário, pedidos pausados e entrega. Daqui dá para pausar e voltar a receber pedidos. Atualiza a cada minuto.
 */
export function GestorLoja({ loja }: { loja: string }) {
  const navigate = useNavigate();
  const [settings, setSettings] = useState<StorefrontSettings | null>(null);
  const [delivery, setDelivery] = useState<StorefrontDelivery | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api
      .storefrontAdmin()
      .then((data) => {
        setSettings(data.settings);
        setDelivery(data.delivery);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => {
      setTick((value) => value + 1);
      load();
    }, 60_000);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const status = storeState({
    online,
    settings,
    opening: settings ? openingStatus(settings.openingHours) : null,
    activeZones: delivery ? delivery.zones.filter((zone) => zone.active).length : 0
  });

  const togglePause = async () => {
    if (!settings || saving) return;
    const pause = settings.acceptingOrders;
    if (
      pause &&
      !window.confirm('Pausar os pedidos novos? O cardápio continua no ar, mas ninguém consegue pedir até você voltar.')
    )
      return;
    setSaving(true);
    setError('');
    try {
      setSettings(await api.saveStorefrontSettings({ acceptingOrders: !pause }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível alterar agora.');
    } finally {
      setSaving(false);
    }
  };

  const go = (screen: string) => navigate({ pathname: '/dashboard', search: `?tela=${screen}` });

  return (
    <div className="gestor-loja" ref={box}>
      <button
        type="button"
        className={`gestor-loja-selo is-${status.state}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <i aria-hidden="true" />
        <span>
          <strong>{loja}</strong>
          <small>{status.label}</small>
        </span>
        <Icon name="chevronDown" />
      </button>
      {open && (
        <section className="gestor-popover gestor-loja-painel" role="dialog" aria-label="Situação da loja">
          <header>
            <strong>{loja}</strong>
            <small>Conferido a cada minuto.</small>
          </header>
          <ul>
            {status.checks.map((check) => (
              <li key={check.id} className={check.ok ? 'is-ok' : 'is-problema'}>
                <i aria-hidden="true">{check.ok ? '✓' : '!'}</i>
                <span>
                  <strong>{check.label}</strong>
                  <small>{check.detail}</small>
                </span>
                {check.fix && (
                  <button type="button" onClick={() => go(check.fix!)}>
                    Resolver
                  </button>
                )}
              </li>
            ))}
          </ul>
          {error && (
            <p className="gestor-erro" role="alert">
              {error}
            </p>
          )}
          <footer>
            {settings?.slug && (
              <button type="button" onClick={() => setQrOpen(true)}>
                Link e QR Code
              </button>
            )}
            {settings && (
              <button
                type="button"
                className={settings.acceptingOrders ? 'danger' : 'primary'}
                disabled={saving || !settings.enabled}
                onClick={() => void togglePause()}
              >
                {saving ? 'Salvando…' : settings.acceptingOrders ? 'Pausar pedidos' : 'Voltar a receber pedidos'}
              </button>
            )}
          </footer>
        </section>
      )}
      {qrOpen && settings?.slug && (
        <CardapioDigitalDialog slug={settings.slug} loja={loja} onClose={() => setQrOpen(false)} />
      )}
    </div>
  );
}
