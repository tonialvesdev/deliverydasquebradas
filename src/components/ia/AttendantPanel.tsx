import { useEffect, useRef, useState } from 'react';
import { api, type AttendantStatus } from '../../services/api/client';
import { MAX_INSTRUCTIONS } from '../../utils/atendente';
import { whatsappLink } from '../../utils/crm';
import { LoadingRows } from '../ui';

const when = (iso: string) =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo'
      })
    : '';
const INSTRUCTIONS_EXAMPLE =
  'Ex.: Aceitamos Pix, cartão e dinheiro na entrega. Entregamos nos bairros Centro, Jardim e Vila Nova. Toda terça a pizza grande sai por R$ 49,90. Não temos opção sem glúten.';

type ChatLine = { role: 'user' | 'assistant'; content: string; handoff?: boolean };

/** Atendente de IA no WhatsApp: liga e desliga, informações da loja, conversas passadas para a equipe e teste. */
export function AttendantPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [status, setStatus] = useState<AttendantStatus | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [takeOrders, setTakeOrders] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState('');
  const [thinking, setThinking] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  const load = () =>
    api
      .attendant()
      .then((value) => {
        setStatus(value);
        setEnabled(value.enabled);
        setInstructions(value.instructions);
        setTakeOrders(value.takeOrders);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o atendente.'));
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [chat, thinking]);

  const save = async (nextEnabled = enabled) => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await api.saveAttendant({ enabled: nextEnabled, instructions, takeOrders });
      setEnabled(saved.enabled);
      setInstructions(saved.instructions);
      setTakeOrders(saved.takeOrders);
      setStatus((current) => current && { ...current, ...saved });
      setMessage(
        saved.enabled ? 'Atendente ligado: ele responde as novas mensagens do WhatsApp.' : 'Atendente desligado.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || thinking) return;
    const next: ChatLine[] = [...chat, { role: 'user', content: text }];
    setChat(next);
    setDraft('');
    setThinking(true);
    setError('');
    try {
      const result = await api.testAttendant(
        next.map(({ role, content }) => ({ role, content })),
        instructions
      );
      setChat([...next, { role: 'assistant', content: result.reply, handoff: result.handoff }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'A IA não respondeu.');
      setChat(chat);
      setDraft(text);
    } finally {
      setThinking(false);
    }
  };

  const giveBack = async (contact: string) => {
    try {
      await api.releaseAttendantHandoff(contact);
      setStatus(
        (current) => current && { ...current, handoffs: current.handoffs.filter((item) => item.contact !== contact) }
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível devolver a conversa.');
    }
  };

  const blockers = status
    ? ([
        !status.configured &&
          'O atendente ainda não foi ativado neste servidor. Quem cuida da hospedagem precisa colocar a chave ANTHROPIC_API_KEY (veja o guia de publicação).',
        !status.whatsappConnected &&
          'Conecte o WhatsApp oficial (Cloud API) na aba WhatsApp: é por ele que o atendente recebe e responde.'
      ].filter(Boolean) as string[])
    : [];

  return (
    <section
      className={`operations-module store-tool attendant-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Inteligência artificial</p>
          <h1>Atendente de IA no WhatsApp</h1>
          <span>
            Responde na hora as dúvidas dos clientes (cardápio, preços, horário, entrega) com as informações da sua loja
            e manda o link do cardápio para o pedido. Reclamação ou pedido para falar com alguém vai para a sua equipe.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!status && !error && <LoadingRows />}

      {status && (
        <>
          {blockers.map((text) => (
            <p key={text} className="attendant-blocker">
              {text}
            </p>
          ))}
          <div className="store-tool-metrics">
            <article>
              <span>Situação</span>
              <strong className={enabled ? 'attendant-on' : ''}>{enabled ? 'Ligado' : 'Desligado'}</strong>
              <small>
                {enabled && blockers.length
                  ? 'Falta concluir a configuração acima'
                  : enabled
                    ? 'Respondendo as novas mensagens'
                    : 'Ninguém recebe resposta automática'}
              </small>
            </article>
            <article>
              <span>Respostas nos últimos 7 dias</span>
              <strong>{status.repliesWeek}</strong>
              <small>Enviadas pela IA</small>
            </article>
            <article>
              <span>Esperando a equipe</span>
              <strong>{status.handoffs.length}</strong>
              <small>Conversas que a IA passou para vocês</small>
            </article>
          </div>

          <div className="store-tool-form">
            <h2>Informações para o atendente</h2>
            <p className="store-tool-hint attendant-hint">
              Ele já sabe o cardápio com preços e complementos, o horário, a taxa e o tempo de entrega e o link do
              cardápio. Escreva aqui o resto: formas de pagamento, bairros atendidos, promoções, o que não tem.
            </p>
            <label className="campaign-message">
              <span>Informações e regras da loja</span>
              <textarea
                rows={5}
                maxLength={MAX_INSTRUCTIONS}
                placeholder={INSTRUCTIONS_EXAMPLE}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </label>
            <label className="attendant-take-orders">
              <input type="checkbox" checked={takeOrders} onChange={(event) => setTakeOrders(event.target.checked)} />
              <span>
                <strong>Anotar pedidos pelo WhatsApp</strong>
                <small>
                  A IA monta o pedido na conversa e envia um resumo com o valor calculado pelo sistema. O pedido só é
                  registrado quando o cliente toca em "Confirmar pedido".
                </small>
              </span>
            </label>
            <div className="store-tool-actions">
              <button type="button" disabled={saving} onClick={() => void save(enabled)}>
                Salvar informações
              </button>
              <button
                type="button"
                className="store-tool-primary"
                disabled={saving}
                onClick={() => void save(!enabled)}
              >
                {enabled ? 'Desligar atendente' : 'Ligar atendente'}
              </button>
            </div>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
            <p className="store-tool-hint">
              Quando alguém da equipe responde um cliente pelo sistema, a IA fica fora dessa conversa por 12 horas. Ela
              nunca confirma pagamentos.{' '}
              {takeOrders
                ? 'A tela de teste abaixo só tira dúvidas: ela não monta pedidos.'
                : 'O pedido é feito pelo cardápio.'}
            </p>
          </div>

          <h2 className="store-tool-subtitle">Teste o atendente</h2>
          <div className="attendant-chat">
            <div className="attendant-chat-log" aria-live="polite">
              {chat.length === 0 && (
                <p className="attendant-chat-empty">
                  Escreva como se fosse um cliente. Ex.: "Vocês entregam no Centro?" ou "Quanto custa a pizza grande?".
                  Nada é enviado no WhatsApp.
                </p>
              )}
              {chat.map((line, index) => (
                <div key={index} className={`attendant-bubble is-${line.role}`}>
                  {line.content}
                  {line.handoff && <small>Passaria a conversa para a equipe</small>}
                </div>
              ))}
              {thinking && <div className="attendant-bubble is-assistant is-typing">digitando…</div>}
              <div ref={chatEnd} />
            </div>
            <form
              className="attendant-chat-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <input
                value={draft}
                maxLength={1000}
                aria-label="Mensagem do cliente para testar o atendente"
                placeholder={
                  status.configured ? 'Mensagem do cliente' : 'Disponível depois de ativar a chave no servidor'
                }
                disabled={!status.configured}
                onChange={(event) => setDraft(event.target.value)}
              />
              <button
                type="submit"
                className="store-tool-primary"
                disabled={!status.configured || thinking || !draft.trim()}
              >
                Enviar
              </button>
              {chat.length > 0 && (
                <button type="button" onClick={() => setChat([])}>
                  Limpar
                </button>
              )}
            </form>
          </div>

          <h2 className="store-tool-subtitle">Conversas passadas para a equipe</h2>
          {status.handoffs.length === 0 ? (
            <p className="store-tool-empty ui-empty">Nenhuma conversa esperando a equipe.</p>
          ) : (
            <div className="campaign-recipients">
              {status.handoffs.map((item) => (
                <article key={item.contact}>
                  <div>
                    <strong>{item.name || `+${item.contact}`}</strong>
                    <small>
                      {when(item.lastAt)} · "{item.lastText.slice(0, 120)}"
                    </small>
                  </div>
                  <div className="store-tool-row-actions">
                    {whatsappLink(item.contact) && (
                      <a href={whatsappLink(item.contact)} target="_blank" rel="noreferrer">
                        WhatsApp
                      </a>
                    )}
                    <button type="button" onClick={() => void giveBack(item.contact)}>
                      Devolver para a IA
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
