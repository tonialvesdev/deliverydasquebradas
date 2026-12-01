import { useEffect, useMemo, useState } from 'react';
import { api, type CouponWithUses, type RecoveryCheckout, type RecoverySummary } from '../../services/api/client';
import { describeCoupon, localDay } from '../../utils/coupons';
import { whatsappLink } from '../../utils/crm';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

type Tab = 'open' | 'contacted' | 'converted' | 'dismissed';

const TABS: { id: Tab; label: string }[] = [
  { id: 'open', label: 'Abandonados' },
  { id: 'contacted', label: 'Contatados' },
  { id: 'converted', label: 'Recuperados' },
  { id: 'dismissed', label: 'Descartados' }
];
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function idleLabel(minutes: number) {
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

/** Mensagem de WhatsApp para o cliente voltar ao pedido. */
export function recoveryMessage(
  cart: Pick<RecoveryCheckout, 'customerName' | 'items'>,
  storefrontUrl: string,
  coupon?: Pick<CouponWithUses, 'code' | 'kind' | 'value' | 'minimumOrder'> | null
) {
  const firstName = cart.customerName.trim().split(/\s+/)[0] || '';
  const items = cart.items.map((item) => `${item.quantity}× ${item.name}`).join(', ');
  return [
    `Oi${firstName ? `, ${firstName}` : ''}! Vimos que você começou um pedido no nosso cardápio e não finalizou: ${items}.`,
    coupon ? `Para você não ficar sem, use o cupom *${coupon.code}* (${describeCoupon(coupon).toLowerCase()}).` : '',
    storefrontUrl ? `Seu pedido continua aqui: ${storefrontUrl}` : '',
    'Se precisar de ajuda, é só responder esta mensagem.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Recuperador de vendas: checkouts do cardápio digital que não viraram pedido. */
export function RecoveryPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [summary, setSummary] = useState<RecoverySummary | null>(null);
  const [tab, setTab] = useState<Tab>('open');
  const [message, setMessage] = useState('');
  const [storefrontUrl, setStorefrontUrl] = useState('');
  const [coupons, setCoupons] = useState<CouponWithUses[]>([]);
  const [couponId, setCouponId] = useState('');

  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .retentionRecovery()
        .then((value) => {
          if (active) setSummary(value);
        })
        .catch((error) => {
          if (active) {
            setSummary(
              (current) =>
                current ?? {
                  carts: [],
                  inProgress: 0,
                  stats: { abandoned: 0, contacted: 0, recovered: 0, recoveredValue: 0 }
                }
            );
            setMessage(error instanceof Error ? error.message : 'Não foi possível carregar o recuperador.');
          }
        });
    void load();
    const timer = window.setInterval(load, 60_000);
    api
      .storefrontAdmin()
      .then(({ settings }) => {
        if (active)
          setStorefrontUrl(
            `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${settings.slug}`
          );
      })
      .catch(() => undefined);
    api
      .coupons()
      .then((items) => {
        if (active)
          setCoupons(
            items.filter(
              (coupon) =>
                coupon.active &&
                (!coupon.expiresOn || coupon.expiresOn >= localDay(new Date())) &&
                (coupon.maxUses === undefined || coupon.uses < coupon.maxUses)
            )
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const coupon = coupons.find((item) => item.id === couponId) ?? null;
  const visible = useMemo(() => (summary?.carts ?? []).filter((cart) => cart.status === tab), [summary, tab]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        TABS.map(({ id }) => [id, (summary?.carts ?? []).filter((cart) => cart.status === id).length])
      ) as Record<Tab, number>,
    [summary]
  );

  const setStatus = async (cart: RecoveryCheckout, status: 'open' | 'contacted' | 'dismissed') => {
    setMessage('');
    try {
      const saved = await api.updateRecovery(cart.id, status);
      setSummary(
        (current) =>
          current && {
            ...current,
            carts: current.carts.map((item) => (item.id === saved.id ? { ...item, ...saved } : item)),
            stats: {
              ...current.stats,
              contacted: current.carts.filter((item) => (item.id === saved.id ? saved.contactedAt : item.contactedAt))
                .length
            }
          }
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível atualizar o checkout.');
    }
  };

  const stats = summary?.stats;
  const rate = stats && stats.abandoned ? Math.round((stats.recovered / stats.abandoned) * 100) : 0;

  return (
    <section
      className={`operations-module store-tool recovery-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Venda mais</p>
          <h1>Recuperador de vendas</h1>
          <span>
            Clientes que preencheram nome e WhatsApp no cardápio digital e não finalizaram o pedido em 20 minutos. Chame
            no WhatsApp com o pedido já escrito e, se quiser, um cupom.
          </span>
        </header>
      )}

      <div className="store-tool-metrics">
        <article>
          <span>Checkouts abandonados</span>
          <strong>{stats?.abandoned ?? '—'}</strong>
          <small>Últimos 30 dias</small>
        </article>
        <article>
          <span>Contatados</span>
          <strong>{stats?.contacted ?? '—'}</strong>
        </article>
        <article>
          <span>Recuperados</span>
          <strong>
            {stats?.recovered ?? '—'} {stats?.recovered ? <small>{rate}%</small> : null}
          </strong>
          <small>Viraram pedido depois do contato</small>
        </article>
        <article>
          <span>Valor recuperado</span>
          <strong>{stats ? money(stats.recoveredValue) : '—'}</strong>
          <small>Em produtos</small>
        </article>
      </div>

      <div className="store-tool-toolbar recovery-toolbar">
        <nav className="store-tool-tabs" aria-label="Situação">
          {TABS.map(({ id, label }) => (
            <button key={id} type="button" className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}
              {counts[id] ? ` (${counts[id]})` : ''}
            </button>
          ))}
        </nav>
        {coupons.length > 0 && (
          <label className="recovery-coupon">
            <span>Cupom na mensagem</span>
            <select value={couponId} onChange={(event) => setCouponId(event.target.value)}>
              <option value="">Sem cupom</option>
              {coupons.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {describeCoupon(item)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {summary && summary.inProgress > 0 && (
        <p className="store-tool-hint recovery-live">
          {summary.inProgress === 1
            ? '1 cliente está finalizando um pedido agora.'
            : `${summary.inProgress} clientes estão finalizando um pedido agora.`}
        </p>
      )}
      {message && (
        <p className="store-tool-message" role="status">
          {message}
        </p>
      )}

      {summary === null && <LoadingRows />}
      {summary &&
        visible.length === 0 &&
        (tab === 'open' ? (
          <EmptyState icon="cart" title="Nenhum checkout abandonado.">
            Quando alguém preencher os dados no cardápio e não finalizar, aparece aqui.
          </EmptyState>
        ) : (
          <EmptyState
            icon="cart"
            title={tab === 'converted' ? 'Nenhum pedido recuperado ainda.' : 'Nada por aqui.'}
            compact
          />
        ))}

      <div className="recovery-list">
        {visible.map((cart) => {
          const link = whatsappLink(cart.customerPhone, recoveryMessage(cart, storefrontUrl, coupon));
          return (
            <article key={cart.id} className={`recovery-card is-${cart.status}`}>
              <header>
                <div>
                  <strong>{cart.customerName}</strong>
                  <small>
                    {cart.customerPhone} · {cart.fulfillment === 'delivery' ? 'Entrega' : 'Retirada'}
                  </small>
                </div>
                <div>
                  <b>{money(cart.subtotal)}</b>
                  <small>{idleLabel(cart.idleMinutes)}</small>
                </div>
              </header>
              <ul>
                {cart.items.map((item, index) => (
                  <li key={`${item.productId}-${index}`}>
                    {item.quantity}× {item.name}
                  </li>
                ))}
              </ul>
              {cart.status === 'converted' && (
                <p className="recovery-converted">Virou o pedido #{cart.convertedOrderNumber}</p>
              )}
              {cart.contactedAt && cart.status !== 'converted' && (
                <p className="recovery-contacted">
                  Contatado em{' '}
                  {new Date(cart.contactedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                </p>
              )}
              {cart.status !== 'converted' && (
                <div className="store-tool-row-actions">
                  {link && cart.status !== 'dismissed' && (
                    <a
                      className="recovery-whatsapp"
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => {
                        if (cart.status === 'open') void setStatus(cart, 'contacted');
                      }}
                    >
                      Chamar no WhatsApp
                    </a>
                  )}
                  {cart.status === 'dismissed' ? (
                    <button type="button" onClick={() => void setStatus(cart, 'open')}>
                      Restaurar
                    </button>
                  ) : (
                    <button type="button" className="danger-text" onClick={() => void setStatus(cart, 'dismissed')}>
                      Descartar
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <p className="store-tool-hint">
        O WhatsApp abre com a mensagem pronta; é só enviar. Quando o cliente faz o pedido (pelo cardápio, PDV ou
        WhatsApp com o mesmo número), o checkout passa para “Recuperados” sozinho. Checkouts ficam guardados por 30
        dias.
      </p>
    </section>
  );
}
