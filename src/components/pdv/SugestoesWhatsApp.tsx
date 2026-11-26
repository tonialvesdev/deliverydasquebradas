import { useState } from 'react';
import type { WhatsAppMessage } from '../../types';

const hora = (value: string) => new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Quantas sugestões aparecem abertas; o resto fica em "ver mais". */
const VISIVEIS = 3;

/**
 * Mensagens do WhatsApp com cara de pedido. Não viram pedido sozinhas: o atendente lê e decide
 * "Registrar como pedido" (entra no quadro, com valor a confirmar) ou "Não é pedido" (some daqui).
 */
export function SugestoesWhatsApp({
  messages,
  registering,
  onRegister,
  onDismiss
}: {
  messages: WhatsAppMessage[];
  registering: string[];
  onRegister: (message: WhatsAppMessage) => void;
  onDismiss: (id: string) => void;
}) {
  const [todas, setTodas] = useState(false);
  if (!messages.length) return null;
  const lista = todas ? messages : messages.slice(0, VISIVEIS);
  return (
    <section className="pdv-whatsapp-suggestions" aria-label="Possíveis pedidos no WhatsApp">
      <header>
        <strong>
          {messages.length === 1 ? 'Possível pedido no WhatsApp' : `${messages.length} possíveis pedidos no WhatsApp`}
        </strong>
        <span>Só vira pedido se você registrar.</span>
      </header>
      <ul>
        {lista.map((message) => {
          const ocupado = registering.includes(message.id);
          const nome = message.contactName || `Cliente ${message.from.slice(-4)}`;
          return (
            <li key={message.id}>
              <div className="pdv-whatsapp-suggestion-text">
                <small>
                  {nome} · {hora(message.createdAt)}
                </small>
                <p>{message.text}</p>
              </div>
              <div className="pdv-whatsapp-suggestion-actions">
                <button
                  type="button"
                  className="is-primary"
                  disabled={ocupado}
                  onClick={() => onRegister(message)}
                  aria-label={`Registrar como pedido a mensagem de ${nome}`}
                >
                  {ocupado ? 'Registrando…' : 'Registrar como pedido'}
                </button>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => onDismiss(message.id)}
                  aria-label={`Não é pedido: mensagem de ${nome}`}
                >
                  Não é pedido
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {messages.length > VISIVEIS && (
        <button type="button" className="pdv-whatsapp-suggestions-more" onClick={() => setTodas((value) => !value)}>
          {todas ? 'Mostrar menos' : `Ver mais ${messages.length - VISIVEIS}`}
        </button>
      )}
    </section>
  );
}
