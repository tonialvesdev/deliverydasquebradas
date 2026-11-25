import { useEffect, useRef, useState } from 'react';
import { api, type IfoodCancellationReasonView } from '../../services/api/client';
import type { StorefrontOrder } from '../../types';
import { CANCEL_REASONS, cancelMessage, type CancelReasonId } from '../../utils/cancelamento';
import { whatsappLink, whatsappNumber } from '../../utils/crm';
import type { PdvOrder } from './types';

type Props = {
  order: PdvOrder;
  businessName: string;
  onClose: () => void;
  /** Pedido já cancelado no servidor. */
  onCancelled: (order: StorefrontOrder, notice: string) => void;
};

/**
 * Cancelar pedido: escolhe o motivo, confere a mensagem pronta e decide se o cliente
 * é avisado. Com o WhatsApp conectado, o robô envia sozinho; sem ele, oferece abrir
 * o WhatsApp com a mensagem já escrita.
 */
export function CancelOrderDialog({ order, businessName, onClose, onCancelled }: Props) {
  const [reason, setReason] = useState<CancelReasonId>('customer_gave_up');
  // Pix online já pago volta sozinho para o cliente ao cancelar: a mensagem já avisa isso.
  const pixPaid = order.onlinePayment?.status === 'paid' && order.onlinePayment.kind === 'pix';
  const template = (id: CancelReasonId) => {
    const text = cancelMessage(id, { customer: order.customer, orderNumber: order.id, store: businessName });
    if (!pixPaid) return text;
    const note = 'O valor pago pelo Pix será devolvido automaticamente em até 24 horas.';
    const signature = text.lastIndexOf(' — ');
    return signature > 0 ? `${text.slice(0, signature)} ${note}${text.slice(signature)}` : `${text} ${note}`;
  };
  const [message, setMessage] = useState(() => template('customer_gave_up'));
  const [edited, setEdited] = useState(false);
  // Pedido do iFood: o iFood avisa o cliente; o telefone é um 0800 do iFood, não o WhatsApp dele.
  const fromIfood = Boolean(order.ifood);
  const hasPhone = !fromIfood && Boolean(whatsappNumber(order.phone));
  /** Motivos aceitos pelo iFood para este pedido (a API do iFood exige um código). */
  const [ifoodReasons, setIfoodReasons] = useState<IfoodCancellationReasonView[] | null>(null);
  const [ifoodCode, setIfoodCode] = useState('');
  useEffect(() => {
    if (!fromIfood || !order.storefrontOrderId) return;
    let active = true;
    api
      .ifoodCancellationReasons(order.storefrontOrderId)
      .then((result) => {
        if (active) {
          setIfoodReasons(result.reasons);
          setIfoodCode((current) => current || result.reasons[0]?.cancelCodeId || '');
        }
      })
      .catch(() => {
        if (active) setIfoodReasons([]);
      });
    return () => {
      active = false;
    };
  }, [fromIfood, order.storefrontOrderId]);
  const [notify, setNotify] = useState(hasPhone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /** Depois de cancelar sem o envio automático: link para a equipe mandar a mensagem. */
  const [manual, setManual] = useState<{ reason: string; link: string } | null>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const chooseReason = (id: CancelReasonId) => {
    setReason(id);
    // Troca a mensagem pela do motivo, a não ser que a equipe já tenha escrito a dela.
    if (!edited) setMessage(template(id));
  };

  const confirm = async () => {
    if (!order.storefrontOrderId) return;
    setSaving(true);
    setError('');
    try {
      const result = await api.cancelStorefrontOrder(order.storefrontOrderId, {
        reason,
        message: message.trim(),
        notify: notify && hasPhone,
        ...(fromIfood && ifoodCode ? { ifoodCancellationCode: ifoodCode } : {})
      });
      if (fromIfood) {
        onCancelled(result.order, `Pedido #${order.id} cancelado. O pedido de cancelamento foi enviado ao iFood.`);
        onClose();
        return;
      }
      const link = whatsappLink(order.phone, result.order.cancelMessage ?? message);
      if (result.notification === 'sent') {
        onCancelled(result.order, `Pedido #${order.id} cancelado. O cliente recebeu a mensagem no WhatsApp.`);
        onClose();
        return;
      }
      if (notify && link && (result.notification === 'whatsapp_off' || result.notification === 'failed')) {
        onCancelled(result.order, `Pedido #${order.id} cancelado.`);
        setManual({
          reason:
            result.notification === 'failed'
              ? `O envio automático falhou${result.notificationError ? ` (${result.notificationError})` : ''}.`
              : 'O WhatsApp automático não está conectado.',
          link
        });
        return;
      }
      onCancelled(
        result.order,
        `Pedido #${order.id} cancelado${result.notification === 'no_phone' ? ' (sem telefone para avisar o cliente)' : ''}.`
      );
      onClose();
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : 'Não foi possível cancelar o pedido.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="pdv-draft-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!saving) onClose();
      }}
    >
      <section
        className="pdv-draft-dialog pdv-cancel-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdv-cancel-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {manual ? (
          <>
            <div>
              <small>Pedido #{order.id} cancelado</small>
              <h2 id="pdv-cancel-title">Avise o cliente</h2>
              <p>{manual.reason} Abra o WhatsApp com a mensagem pronta e toque em enviar.</p>
            </div>
            <blockquote className="pdv-cancel-preview">{message}</blockquote>
            <div className="pdv-cancel-actions">
              <button type="button" onClick={onClose}>
                Fechar
              </button>
              <a
                className="pdv-cancel-whatsapp"
                href={manual.link}
                target="_blank"
                rel="noreferrer"
                onClick={() => window.setTimeout(onClose, 300)}
              >
                Abrir WhatsApp
              </a>
            </div>
          </>
        ) : (
          <>
            <div>
              <small>
                Pedido #{order.id} · {order.customer}
              </small>
              <h2 id="pdv-cancel-title">Cancelar pedido</h2>
              <p>O pedido sai da fila, não conta nas vendas e o cupom ou cashback usado volta para o cliente.</p>
              {order.onlinePayment?.status === 'paid' && (
                <p className="pdv-cancel-refund-note">
                  {pixPaid ? (
                    <>
                      Pago pelo Pix online: ao cancelar, <b>o valor volta sozinho para o cliente</b>. Se o banco recusar
                      na hora, o sistema tenta de novo por até 24 horas.
                    </>
                  ) : (
                    <>
                      Pago na maquininha: depois de cancelar, toque em <b>Estornar pagamento</b> no pedido para devolver
                      o valor.
                    </>
                  )}
                </p>
              )}
            </div>
            <fieldset className="pdv-cancel-reasons">
              <legend>Motivo</legend>
              {CANCEL_REASONS.map((item, index) => (
                <label key={item.id} className={reason === item.id ? 'active' : ''}>
                  <input
                    ref={index === 0 ? firstField : undefined}
                    type="radio"
                    name="cancel-reason"
                    checked={reason === item.id}
                    onChange={() => chooseReason(item.id)}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>
            {fromIfood && (
              <label className="pdv-cancel-ifood">
                <span>Motivo informado ao iFood</span>
                {ifoodReasons === null ? (
                  <small>Buscando os motivos aceitos pelo iFood…</small>
                ) : ifoodReasons.length ? (
                  <select value={ifoodCode} onChange={(event) => setIfoodCode(event.target.value)}>
                    {ifoodReasons.map((item) => (
                      <option key={item.cancelCodeId} value={item.cancelCodeId}>
                        {item.description}
                      </option>
                    ))}
                  </select>
                ) : (
                  <small>Não foi possível consultar o iFood agora; o motivo mais próximo será enviado.</small>
                )}
                <small>
                  O iFood avisa o cliente e pode recusar o cancelamento; se recusar, o pedido volta para o quadro.
                </small>
              </label>
            )}
            {!fromIfood && (
              <label className="pdv-cancel-message">
                <span>Mensagem para o cliente</span>
                <textarea
                  value={message}
                  maxLength={1000}
                  rows={5}
                  onChange={(event) => {
                    setMessage(event.target.value);
                    setEdited(true);
                  }}
                />
                {edited && (
                  <button
                    type="button"
                    className="pdv-cancel-restore"
                    onClick={() => {
                      setMessage(template(reason));
                      setEdited(false);
                    }}
                  >
                    Usar a mensagem pronta
                  </button>
                )}
              </label>
            )}
            {!fromIfood && (
              <label className="pdv-cancel-notify">
                <input
                  type="checkbox"
                  checked={notify}
                  disabled={!hasPhone}
                  onChange={(event) => setNotify(event.target.checked)}
                />{' '}
                {hasPhone ? 'Avisar o cliente no WhatsApp' : 'Sem telefone: o cliente não será avisado'}
              </label>
            )}
            {error && (
              <p className="pdv-cancel-error" role="alert">
                {error}
              </p>
            )}
            <div className="pdv-cancel-actions">
              <button type="button" onClick={onClose} disabled={saving}>
                Voltar
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => void confirm()}
                disabled={saving || !message.trim()}
              >
                {saving ? 'Cancelando…' : 'Cancelar pedido'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
