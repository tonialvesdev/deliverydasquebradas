import { useEffect, useState, type CSSProperties } from 'react';
import { api, type StatusNoticesView } from '../../services/api/client';
import {
  NOTICE_STEPS,
  NOTICE_VARIABLES,
  renderNotice,
  type NoticeSettings,
  type NoticeStep,
  type NoticeStepConfig,
  type NoticeVariable
} from '../../utils/avisos';
import { LoadingRows } from '../ui';

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
const EXAMPLE = Object.fromEntries(NOTICE_VARIABLES.map((variable) => [variable.id, variable.example])) as Record<
  NoticeVariable,
  string
>;
const STATUS_LABEL = { sent: 'Enviado', failed: 'Falhou', skipped: 'Não enviado', sending: 'Enviando' } as const;

/** Avisos de status do pedido no WhatsApp: liga cada etapa e define o texto e o modelo aprovado da Meta. */
export function StatusNoticesPanel({ onBack, embedded = false }: { onBack: () => void; embedded?: boolean }) {
  const [view, setView] = useState<StatusNoticesView | null>(null);
  const [steps, setSteps] = useState<NoticeSettings['steps'] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api
      .statusNotices()
      .then((result) => {
        setView(result);
        setSteps(result.steps);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os avisos.'));
  }, []);

  const change = (step: NoticeStep, changes: Partial<NoticeStepConfig>) => {
    setSteps((current) => current && { ...current, [step]: { ...current[step], ...changes } });
    setDirty(true);
    setMessage('');
  };

  const save = async () => {
    if (!steps) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await api.saveStatusNotices(steps);
      setView(saved);
      setSteps(saved.steps);
      setDirty(false);
      setMessage('Avisos salvos.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={`operations-module store-tool notices-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Relacionamento</p>
          <h1>Avisos de status no WhatsApp</h1>
          <span>
            O cliente recebe uma mensagem quando o pedido muda de etapa. Sai pelo WhatsApp oficial da loja, sem você
            precisar escrever nada na hora.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!steps && !error && <LoadingRows label="Carregando avisos…" />}

      {view && steps && (
        <>
          {!view.whatsappConnected && (
            <div className="stock-alert is-info">
              <strong>WhatsApp ainda não conectado</strong>
              <span>
                Conecte o número da loja na tela do WhatsApp para os avisos saírem. Enquanto isso, nada é enviado.
              </span>
            </div>
          )}

          <div className="notice-rules">
            <p>
              <b>Como funciona a regra da Meta:</b> dentro de 24 horas depois da última mensagem do cliente, o aviso vai
              como texto livre. Fora dessa janela, só vale um <b>modelo (template) aprovado</b> pela Meta. Por isso,
              para cada etapa você pode informar o nome do modelo, o idioma e quais dados entram em{' '}
              <code>{'{{1}}'}</code>, <code>{'{{2}}'}</code>… Sem modelo, o aviso fora das 24 horas não é enviado.
            </p>
            <p>Cada etapa é avisada uma vez só por pedido. Falhas no envio não atrapalham o andamento do pedido.</p>
          </div>

          <div className="notice-steps">
            {NOTICE_STEPS.map((definition) => {
              const config = steps[definition.id];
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
                  </header>
                  <label className="notice-field">
                    <span>Mensagem (dentro das 24 horas)</span>
                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={config.text}
                      onChange={(event) => change(definition.id, { text: event.target.value })}
                    />
                  </label>
                  <p className="notice-preview" aria-label="Pré-visualização">
                    <small>Exemplo</small>
                    {renderNotice(config.text, EXAMPLE)}
                  </p>
                  <div className="notice-template">
                    <label className="notice-field">
                      <span>Modelo aprovado na Meta (fora das 24 horas)</span>
                      <input
                        value={config.templateName}
                        maxLength={512}
                        placeholder="ex.: pedido_aceito"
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
                      {config.templateParams.length === 0 && (
                        <small>Nenhum parâmetro: use se o modelo não tem variáveis.</small>
                      )}
                      {config.templateParams.map((param, index) => (
                        <div className="notice-param" key={index}>
                          <b>{`{{${index + 1}}}`}</b>
                          <select
                            aria-label={`Parâmetro ${index + 1}`}
                            value={param}
                            onChange={(event) =>
                              change(definition.id, {
                                templateParams: config.templateParams.map((item, position) =>
                                  position === index ? (event.target.value as NoticeVariable) : item
                                )
                              })
                            }
                          >
                            {NOTICE_VARIABLES.map((variable) => (
                              <option key={variable.id} value={variable.id}>
                                {variable.label}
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
                            change(definition.id, { templateParams: [...config.templateParams, 'cliente'] })
                          }
                        >
                          + Adicionar parâmetro
                        </button>
                      )}
                    </div>
                  )}
                  {definition.id === 'cancelled' && (
                    <p className="store-tool-hint">
                      Vale quando o pedido muda para cancelado pela mudança de etapa. No botão “Cancelar pedido” do PDV,
                      o aviso segue a opção escolhida ali, com a mensagem do motivo.
                    </p>
                  )}
                </article>
              );
            })}
          </div>

          <div className="store-tool-toolbar">
            <button type="button" className="store-tool-primary" disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Salvando…' : 'Salvar avisos'}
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
              <strong>Nenhum aviso enviado ainda.</strong> Os envios e as falhas aparecem aqui assim que um pedido mudar
              de etapa.
            </p>
          ) : (
            <div className="store-tool-table-wrap">
              <table className="store-tool-table">
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Pedido</th>
                    <th>Etapa</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {view.recent.map((item) => (
                    <tr key={item.id}>
                      <td>{when(item.at)}</td>
                      <td>#{item.orderNumber}</td>
                      <td>{NOTICE_STEPS.find((step) => step.id === item.step)?.label ?? item.step}</td>
                      <td>
                        <em
                          className={`store-tool-badge ${item.status === 'sent' ? 'is-ok' : item.status === 'failed' ? 'cash-short' : 'is-muted'}`}
                        >
                          {STATUS_LABEL[item.status]}
                          {item.status === 'sent' && item.mode
                            ? item.mode === 'template'
                              ? ' · modelo'
                              : ' · texto'
                            : ''}
                        </em>
                        {item.error && (
                          <>
                            <br />
                            <small>{item.error}</small>
                          </>
                        )}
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
