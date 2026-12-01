import { useEffect, useState, type CSSProperties } from 'react';
import { api, type AutomationsResponse } from '../../services/api/client';
import {
  AUTOMATION_VARIABLES,
  ACTIVE_AUTOMATIONS,
  AUTOMATIONS,
  renderAutomation,
  type AutomationConfig,
  type AutomationKind,
  type AutomationSettings,
  type AutomationVariable
} from '../../utils/automacoes';
import { LoadingRows } from '../ui';

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const STATUS_LABEL = { sent: 'Enviado', failed: 'Falhou', skipped: 'Não enviado', sending: 'Enviando' } as const;
const MODE_LABEL = { text: 'texto', template: 'modelo', email: 'e-mail' } as const;
const EXAMPLE: Record<AutomationVariable, string> = {
  cliente: 'Ana',
  loja: 'Pizzaria Bella',
  link: 'https://…/pedido/pizzaria-bella',
  cupom: 'VOLTA7K2Q',
  desconto: '10%',
  validade: '18/11',
  saldo: 'R$ 12,40',
  vencimento: '15/11',
  pedido: '2087',
  nota: '2/5',
  comentario: 'Chegou fria.',
  resumo: '38 pedidos · R$ 2.140,00 vendidos · ticket médio R$ 56,32'
};
const label = (kind: AutomationKind) => AUTOMATIONS.find((item) => item.id === kind)?.label ?? kind;

/** Automações no WhatsApp: liga cada uma, ajusta texto e regras e vê quanto cada uma trouxe. */
export function AutomationsPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [view, setView] = useState<AutomationsResponse | null>(null);
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api
      .automations()
      .then((result) => {
        setView(result);
        setSettings(result.settings);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as automações.')
      );
  }, []);

  const update = (changes: Partial<AutomationSettings>) => {
    setSettings((current) => current && { ...current, ...changes });
    setDirty(true);
    setMessage('');
  };
  const change = (kind: AutomationKind, changes: Partial<AutomationConfig>) => {
    setSettings(
      (current) =>
        current && { ...current, kinds: { ...current.kinds, [kind]: { ...current.kinds[kind], ...changes } } }
    );
    setDirty(true);
    setMessage('');
  };
  const number = (value: string) => Number(value.replace(',', '.')) || 0;

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await api.saveAutomations(settings);
      setSettings(saved);
      setDirty(false);
      setMessage('Automações salvas. Elas são conferidas a cada minuto.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const totals = view
    ? Object.values(view.stats).reduce(
        (sum, item) => ({
          sent: sum.sent + item.sent,
          orders: sum.orders + item.orders,
          revenue: sum.revenue + item.revenue
        }),
        { sent: 0, orders: 0, revenue: 0 }
      )
    : null;

  return (
    <section
      className={`operations-module store-tool notices-panel automations-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Clientes</p>
          <h1>Automações no WhatsApp</h1>
          <span>
            Mensagens que saem sozinhas na hora certa: carrinho abandonado, cliente sumido, avaliação e mais. Cada uma
            mostra quantos pedidos e quanto trouxe.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!settings && !error && <LoadingRows label="Carregando automações…" />}

      {view && settings && totals && (
        <>
          {!view.whatsappConnected && (
            <div className="stock-alert is-info">
              <strong>WhatsApp ainda não conectado</strong>
              <span>
                Conecte o número da loja na tela do WhatsApp. Sem ele, só os avisos para o dono por e-mail funcionam.
              </span>
            </div>
          )}

          <div className="automation-results" aria-label="Resultado dos últimos 30 dias">
            <article>
              <span>Mensagens enviadas</span>
              <strong>{totals.sent}</strong>
              <small>últimos 30 dias</small>
            </article>
            <article>
              <span>Pedidos que vieram depois</span>
              <strong>{totals.orders}</strong>
              <small>até 7 dias depois da mensagem</small>
            </article>
            <article>
              <span>Vendido com as automações</span>
              <strong>{money(totals.revenue)}</strong>
              <small>soma desses pedidos</small>
            </article>
          </div>

          <div className="notice-rules">
            <p>
              <b>Regras que protegem a loja e o cliente:</b> ofertas só para quem marcou “quero receber ofertas” no
              cardápio; quem responder <b>SAIR</b> não recebe mais nada daqui; mensagens para clientes só entre{' '}
              {settings.sendFrom} e {settings.sendUntil}; e cada mensagem sai uma vez só.
            </p>
            <p>
              Fora das 24 horas depois da última mensagem do cliente, a Meta só aceita <b>modelo aprovado</b> (e cobra
              cada envio de oferta na conta da loja). Sem modelo, a mensagem fora da janela não é enviada.
            </p>
          </div>

          <div className="automation-general">
            <label className="notice-field">
              <span>Enviar para clientes a partir de</span>
              <input
                type="time"
                value={settings.sendFrom}
                onChange={(event) => update({ sendFrom: event.target.value })}
              />
            </label>
            <label className="notice-field">
              <span>até</span>
              <input
                type="time"
                value={settings.sendUntil}
                onChange={(event) => update({ sendUntil: event.target.value })}
              />
            </label>
            <label className="notice-field">
              <span>Ofertas por cliente a cada 7 dias</span>
              <input
                inputMode="numeric"
                value={settings.weeklyLimit}
                onChange={(event) => update({ weeklyLimit: number(event.target.value) })}
              />
            </label>
            <label className="notice-field">
              <span>E-mail do dono (alertas e resumo)</span>
              <input
                type="email"
                value={settings.ownerEmail}
                placeholder="o e-mail da conta, se vazio"
                onChange={(event) => update({ ownerEmail: event.target.value })}
              />
            </label>
            <label className="notice-field">
              <span>WhatsApp do dono (opcional)</span>
              <input
                inputMode="tel"
                value={settings.ownerPhone}
                placeholder="(11) 99999-9999"
                onChange={(event) => update({ ownerPhone: event.target.value })}
              />
            </label>
          </div>
          {!view.emailConfigured && (
            <p className="store-tool-hint">
              O servidor ainda não tem envio de e-mail configurado: os avisos para o dono só saem pelo WhatsApp do dono,
              se ele for cadastrado acima.
            </p>
          )}

          <div className="notice-steps">
            {ACTIVE_AUTOMATIONS.map((definition) => {
              const config = settings.kinds[definition.id];
              const stats = view.stats[definition.id];
              return (
                <article key={definition.id} className={`notice-step${config.enabled ? ' is-on' : ''}`}>
                  <header>
                    <label className="notice-toggle">
                      <input
                        type="checkbox"
                        checked={config.enabled}
                        onChange={(event) => change(definition.id, { enabled: event.target.checked })}
                      />
                      <span>
                        <strong>{definition.label}</strong>
                        <small>{definition.when}</small>
                      </span>
                    </label>
                    {definition.audience !== 'owner' && (
                      <span className="automation-stat">
                        {stats.sent} enviadas · {stats.orders} pedidos · {money(stats.revenue)}
                      </span>
                    )}
                  </header>
                  <p className="store-tool-hint">{definition.why}</p>
                  {definition.audience === 'marketing' && (
                    <p className="automation-tag">Oferta: só para quem aceitou receber, e entra no limite semanal.</p>
                  )}

                  <div className="automation-numbers">
                    {definition.fields.includes('delayMinutes') && (
                      <label className="notice-field">
                        <span>Esperar (minutos)</span>
                        <input
                          inputMode="numeric"
                          value={config.delayMinutes}
                          onChange={(event) => change(definition.id, { delayMinutes: number(event.target.value) })}
                        />
                      </label>
                    )}
                    {definition.fields.includes('days') && (
                      <label className="notice-field">
                        <span>
                          {definition.id === 'reactivation'
                            ? 'Dias sem pedir'
                            : definition.id === 'second_order'
                              ? 'Dias depois do 1º pedido'
                              : 'Dias antes de vencer'}
                        </span>
                        <input
                          inputMode="numeric"
                          value={config.days}
                          onChange={(event) => change(definition.id, { days: number(event.target.value) })}
                        />
                      </label>
                    )}
                    {definition.fields.includes('coupon') && (
                      <>
                        <label className="notice-field">
                          <span>Cupom pessoal (% de desconto, 0 = sem cupom)</span>
                          <input
                            inputMode="numeric"
                            value={config.couponPercent}
                            onChange={(event) => change(definition.id, { couponPercent: number(event.target.value) })}
                          />
                        </label>
                        <label className="notice-field">
                          <span>Validade do cupom (dias)</span>
                          <input
                            inputMode="numeric"
                            value={config.couponDays}
                            onChange={(event) => change(definition.id, { couponDays: number(event.target.value) })}
                          />
                        </label>
                      </>
                    )}
                    {definition.fields.includes('time') && (
                      <label className="notice-field">
                        <span>Horário do resumo</span>
                        <input
                          type="time"
                          value={config.time}
                          onChange={(event) => change(definition.id, { time: event.target.value })}
                        />
                      </label>
                    )}
                  </div>

                  <label className="notice-field">
                    <span>
                      Mensagem
                      {definition.audience === 'owner' ? '' : ' (dentro das 24 horas)'} · use{' '}
                      {definition.variables.map((variable) => `{${variable}}`).join(' ')}
                    </span>
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={config.text}
                      onChange={(event) => change(definition.id, { text: event.target.value })}
                    />
                  </label>
                  <p className="notice-preview" aria-label="Pré-visualização">
                    <small>Exemplo</small>
                    {renderAutomation(config.text, EXAMPLE)}
                  </p>

                  <details className="automation-template">
                    <summary>
                      Modelo aprovado na Meta (fora das 24 horas){config.templateName ? `: ${config.templateName}` : ''}
                    </summary>
                    <div className="notice-template">
                      <label className="notice-field">
                        <span>Nome do modelo</span>
                        <input
                          value={config.templateName}
                          maxLength={512}
                          placeholder={`ex.: ${definition.id}`}
                          onChange={(event) =>
                            change(definition.id, {
                              templateName: event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '')
                            })
                          }
                        />
                      </label>
                      <label className="notice-field notice-language">
                        <span>Idioma</span>
                        <input
                          value={config.templateLanguage}
                          maxLength={12}
                          placeholder="pt_BR"
                          onChange={(event) => change(definition.id, { templateLanguage: event.target.value })}
                        />
                      </label>
                    </div>
                    {config.templateName && (
                      <div className="notice-params">
                        <span>Dados do corpo do modelo, na ordem</span>
                        {config.templateParams.map((param, index) => (
                          <div className="notice-param" key={index}>
                            <b>{`{{${index + 1}}}`}</b>
                            <select
                              aria-label={`Parâmetro ${index + 1}`}
                              value={param}
                              onChange={(event) =>
                                change(definition.id, {
                                  templateParams: config.templateParams.map((item, position) =>
                                    position === index ? (event.target.value as AutomationVariable) : item
                                  )
                                })
                              }
                            >
                              {definition.variables.map((variable) => (
                                <option key={variable} value={variable}>
                                  {AUTOMATION_VARIABLES[variable]}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label={`Tirar parâmetro ${index + 1}`}
                              onClick={() =>
                                change(definition.id, {
                                  templateParams: config.templateParams.filter((_, position) => position !== index)
                                })
                              }
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {config.templateParams.length < 8 && (
                          <button
                            type="button"
                            className="recipe-add"
                            onClick={() =>
                              change(definition.id, {
                                templateParams: [...config.templateParams, definition.variables[0]]
                              })
                            }
                          >
                            + Adicionar parâmetro
                          </button>
                        )}
                      </div>
                    )}
                  </details>
                </article>
              );
            })}
          </div>

          <div className="store-tool-toolbar">
            <button type="button" className="store-tool-primary" disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Salvando…' : 'Salvar automações'}
            </button>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>

          <h2 className="store-tool-subtitle">Últimos envios</h2>
          {view.recent.length === 0 ? (
            <p className="store-tool-empty ui-empty">
              <strong>Nenhuma mensagem automática ainda.</strong> Assim que uma automação ligada encontrar alguém na
              hora certa, o envio aparece aqui.
            </p>
          ) : (
            <div className="store-tool-table-wrap">
              <table className="store-tool-table">
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Automação</th>
                    <th>Para</th>
                    <th>Situação</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {view.recent.map((item) => (
                    <tr key={item.id}>
                      <td>{when(item.at)}</td>
                      <td>{label(item.kind)}</td>
                      <td>{item.name}</td>
                      <td>
                        <em
                          className={`store-tool-badge ${item.status === 'sent' ? 'is-ok' : item.status === 'failed' ? 'cash-short' : 'is-muted'}`}
                        >
                          {STATUS_LABEL[item.status]}
                          {item.status === 'sent' && item.mode ? ` · ${MODE_LABEL[item.mode]}` : ''}
                        </em>
                        {item.couponCode && <small> · cupom {item.couponCode}</small>}
                        {item.error && (
                          <>
                            <br />
                            <small>{item.error}</small>
                          </>
                        )}
                      </td>
                      <td>
                        {item.convertedOrderNumber
                          ? `Pedido #${item.convertedOrderNumber} · ${money(item.revenue ?? 0)}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
