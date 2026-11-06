import { useEffect, useState } from 'react';
import {
  api,
  type PaymentGatewayPayload,
  type PaymentGatewayView,
  type PointTerminal
} from '../../services/api/client';
import type { OnlinePaymentProvider } from '../../types';
import { LoadingRows } from '../ui';

type Provider = PaymentGatewayView['pixProvider'];
type Draft = {
  pixProvider: Provider;
  mpToken: string;
  mpSecret: string;
  asaasKey: string;
  asaasEnvironment: 'sandbox' | 'producao';
  asaasToken: string;
};
type Feedback = { tone: 'ok' | 'error'; text: string } | null;

const PROVIDERS: { id: Provider; label: string }[] = [
  { id: 'none', label: 'Nenhum (Pix pela chave)' },
  { id: 'mercadopago', label: 'Mercado Pago' },
  { id: 'asaas', label: 'Asaas' }
];

const draftFrom = (view: PaymentGatewayView): Draft => ({
  pixProvider: view.pixProvider,
  mpToken: '',
  mpSecret: '',
  asaasKey: '',
  asaasEnvironment: view.asaas.environment,
  asaasToken: ''
});
const terminalLabel = (id: string) => `Point · ${id.split('__').pop() || id}`;

/** URL de webhook pronta para copiar e colar no provedor. */
function WebhookUrl({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  if (!url) return null;
  const copy = () => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2200);
      })
      .catch(() => undefined);
  };
  return (
    <div className="payment-gateway-url">
      <span>URL do webhook</span>
      <code>{url}</code>
      <button type="button" onClick={copy}>
        {copied ? 'Copiada!' : 'Copiar'}
      </button>
    </div>
  );
}

/**
 * Gateways da loja: Pix automático (Mercado Pago ou Asaas, com a conta da própria loja) e a
 * maquininha Mercado Pago Point. As credenciais vão criptografadas; aqui só aparece o final delas.
 */
export function PaymentGatewayPanel() {
  const [view, setView] = useState<PaymentGatewayView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [testing, setTesting] = useState<OnlinePaymentProvider | null>(null);
  const [testResult, setTestResult] = useState<Partial<Record<OnlinePaymentProvider, Feedback>>>({});
  const [terminals, setTerminals] = useState<PointTerminal[] | null>(null);
  const [pointBusy, setPointBusy] = useState(false);
  const [pointFeedback, setPointFeedback] = useState<Feedback>(null);

  useEffect(() => {
    api
      .paymentGateways()
      .then((value) => {
        setView(value);
        setDraft(draftFrom(value));
      })
      .catch((reason) => setLoadError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  if (loadError)
    return (
      <p className="store-tool-error" role="alert">
        {loadError}
      </p>
    );
  if (!view || !draft) return <LoadingRows />;

  const change = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setFeedback(null);
  };

  const save = async (extra?: PaymentGatewayPayload) => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await api.savePaymentGateways(
        extra ?? {
          pixProvider: draft.pixProvider,
          mercadoPago: { accessToken: draft.mpToken || undefined, webhookSecret: draft.mpSecret || undefined },
          asaas: {
            apiKey: draft.asaasKey || undefined,
            environment: draft.asaasEnvironment,
            webhookToken: draft.asaasToken || undefined
          }
        }
      );
      setView(saved);
      setDraft(draftFrom(saved));
      setFeedback({
        tone: 'ok',
        text: saved.pixReady
          ? `Pix automático ligado pelo ${saved.pixProvider === 'asaas' ? 'Asaas' : 'Mercado Pago'}: o cliente recebe um QR que confirma o pagamento sozinho.`
          : 'Configuração salva. O cardápio continua com o Pix pela chave da loja (conferência manual).'
      });
    } catch (reason) {
      setFeedback({ tone: 'error', text: reason instanceof Error ? reason.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  };

  const test = async (provider: OnlinePaymentProvider) => {
    setTesting(provider);
    setTestResult((current) => ({ ...current, [provider]: null }));
    try {
      const result = await api.testPaymentGateway(
        provider,
        provider === 'mercadopago' ? draft.mpToken || undefined : draft.asaasKey || undefined,
        provider === 'asaas' ? draft.asaasEnvironment : undefined
      );
      setTestResult((current) => ({ ...current, [provider]: { tone: 'ok', text: result.message } }));
    } catch (reason) {
      setTestResult((current) => ({
        ...current,
        [provider]: { tone: 'error', text: reason instanceof Error ? reason.message : 'Não foi possível testar.' }
      }));
    } finally {
      setTesting(null);
    }
  };

  const loadTerminals = async () => {
    setPointBusy(true);
    setPointFeedback(null);
    try {
      const list = await api.pointTerminals();
      setTerminals(list);
      if (!list.length)
        setPointFeedback({
          tone: 'error',
          text: 'Nenhuma maquininha Point encontrada nesta conta. Vincule a maquininha à conta no app do Mercado Pago e busque de novo.'
        });
    } catch (reason) {
      setPointFeedback({
        tone: 'error',
        text: reason instanceof Error ? reason.message : 'Não foi possível buscar as maquininhas.'
      });
    } finally {
      setPointBusy(false);
    }
  };

  const chooseTerminal = async (terminal: PointTerminal | null) => {
    setPointBusy(true);
    setPointFeedback(null);
    try {
      let restart = false;
      if (terminal && terminal.operatingMode !== 'PDV') {
        await api.setPointPdvMode(terminal.id);
        restart = true;
        setTerminals(
          (current) =>
            current?.map((item) => (item.id === terminal.id ? { ...item, operatingMode: 'PDV' } : item)) ?? null
        );
      }
      const saved = await api.savePaymentGateways({
        mercadoPago: { terminalId: terminal?.id ?? '', terminalName: terminal ? terminalLabel(terminal.id) : '' }
      });
      setView(saved);
      setPointFeedback({
        tone: 'ok',
        text: terminal
          ? `Maquininha escolhida.${restart ? ' Ela foi colocada no modo PDV: reinicie a maquininha para aplicar.' : ''} No PDV, pedidos em cartão ganham o botão "Cobrar na maquininha".`
          : 'Maquininha removida. O PDV volta a registrar o cartão sem integração.'
      });
    } catch (reason) {
      setPointFeedback({
        tone: 'error',
        text: reason instanceof Error ? reason.message : 'Não foi possível salvar a maquininha.'
      });
    } finally {
      setPointBusy(false);
    }
  };

  const showAsaas = draft.pixProvider === 'asaas' || view.asaas.configured;
  const notice = (value: Feedback | undefined) =>
    value ? (
      <p
        className={value.tone === 'ok' ? 'store-tool-message' : 'store-tool-error'}
        role={value.tone === 'ok' ? 'status' : 'alert'}
      >
        {value.text}
      </p>
    ) : null;

  return (
    <div className="payment-gateways">
      <section className="store-tool-form">
        <div className="payment-gateway-head">
          <h2>Pix automático</h2>
          {view.pixReady ? (
            <em className="store-tool-badge is-ok">Ligado</em>
          ) : (
            <em className="store-tool-badge is-muted">Desligado</em>
          )}
        </div>
        <p className="payment-gateway-lead">
          Com um gateway conectado, cada pedido em Pix ganha um QR Code próprio que vale por 5 minutos. Quando o cliente
          paga, o pedido fica pago sozinho no PDV, sem conferir o extrato. Até lá ele espera em "Novos" e não vai para a
          cozinha; sem pagamento, é cancelado 30 minutos depois de o último Pix vencer. O dinheiro cai na conta da sua
          loja no provedor.
        </p>
        <fieldset className="store-tool-segmented">
          <legend>Quem gera o Pix</legend>
          {PROVIDERS.map((item) => (
            <label key={item.id} className={draft.pixProvider === item.id ? 'active' : ''}>
              <input
                type="radio"
                name="pix-provider"
                checked={draft.pixProvider === item.id}
                onChange={() => change({ pixProvider: item.id })}
              />
              {item.label}
            </label>
          ))}
        </fieldset>
        {draft.pixProvider === 'none' && (
          <p className="store-tool-hint">
            Sem gateway, o cardápio usa a chave Pix acima e você confirma cada pagamento no PDV.
          </p>
        )}
      </section>

      <section className="store-tool-form">
        <div className="payment-gateway-head">
          <h2>Mercado Pago</h2>
          {view.mercadoPago.configured ? (
            <em className="store-tool-badge is-ok">Conectado</em>
          ) : (
            <em className="store-tool-badge is-muted">Não conectado</em>
          )}
        </div>
        <p className="payment-gateway-lead">Serve para o Pix automático e para a maquininha Point.</p>
        <div className="store-tool-grid">
          <label>
            <span>Access token de produção</span>
            <input
              type="password"
              autoComplete="off"
              value={draft.mpToken}
              onChange={(event) => change({ mpToken: event.target.value })}
              placeholder={view.mercadoPago.accessTokenHint || 'APP_USR-…'}
            />
          </label>
          <label>
            <span>Assinatura secreta do webhook</span>
            <input
              type="password"
              autoComplete="off"
              value={draft.mpSecret}
              onChange={(event) => change({ mpSecret: event.target.value })}
              placeholder={view.mercadoPago.webhookSecretHint || 'Cole a assinatura secreta'}
            />
          </label>
        </div>
        <WebhookUrl url={view.webhookUrls.mercadopago} />
        <details className="payment-gateway-help">
          <summary>Onde pegar cada informação</summary>
          <ol>
            <li>
              Entre em <b>mercadopago.com.br/developers</b> → <b>Suas integrações</b> e crie uma aplicação (pagamentos
              online e presenciais).
            </li>
            <li>
              Em <b>Credenciais de produção</b>, copie o <b>Access Token</b> (começa com APP_USR-).
            </li>
            <li>
              Em <b>Webhooks → Configurar notificações</b>, modo produção, cole a URL acima e marque os eventos{' '}
              <b>Pagamentos</b> e <b>Order (Mercado Pago)</b>. Salve e toque em revelar a <b>assinatura secreta</b>.
            </li>
            <li>A conta precisa ter uma chave Pix cadastrada no app do Mercado Pago.</li>
          </ol>
        </details>
        <div className="store-tool-actions payment-gateway-actions">
          {view.mercadoPago.configured && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                if (
                  window.confirm(
                    'Desconectar a conta do Mercado Pago? O Pix automático e a maquininha por ela param de funcionar.'
                  )
                )
                  void save({
                    pixProvider: draft.pixProvider === 'mercadopago' ? 'none' : draft.pixProvider,
                    mercadoPago: { remove: true }
                  });
              }}
            >
              Desconectar
            </button>
          )}
          <button
            type="button"
            disabled={testing !== null || (!draft.mpToken && !view.mercadoPago.configured)}
            onClick={() => void test('mercadopago')}
          >
            {testing === 'mercadopago' ? 'Testando…' : 'Testar conexão'}
          </button>
        </div>
        {notice(testResult.mercadopago)}
      </section>

      {showAsaas && (
        <section className="store-tool-form">
          <div className="payment-gateway-head">
            <h2>Asaas</h2>
            {view.asaas.configured ? (
              <em className="store-tool-badge is-ok">Conectado</em>
            ) : (
              <em className="store-tool-badge is-muted">Não conectado</em>
            )}
          </div>
          <p className="payment-gateway-lead">
            No Asaas, o cliente informa o CPF no checkout para gerar o Pix (exigência do Asaas).
          </p>
          <div className="store-tool-grid">
            <label>
              <span>Chave de API</span>
              <input
                type="password"
                autoComplete="off"
                value={draft.asaasKey}
                onChange={(event) => change({ asaasKey: event.target.value })}
                placeholder={view.asaas.apiKeyHint || '$aact_…'}
              />
            </label>
            <label>
              <span>Ambiente</span>
              <select
                value={draft.asaasEnvironment}
                onChange={(event) =>
                  change({ asaasEnvironment: event.target.value === 'producao' ? 'producao' : 'sandbox' })
                }
              >
                <option value="sandbox">Sandbox (testes)</option>
                <option value="producao">Produção</option>
              </select>
            </label>
            <label>
              <span>Token do webhook</span>
              <input
                type="password"
                autoComplete="off"
                value={draft.asaasToken}
                onChange={(event) => change({ asaasToken: event.target.value })}
                placeholder={view.asaas.webhookTokenHint || 'Mínimo 12 caracteres'}
              />
            </label>
          </div>
          <WebhookUrl url={view.webhookUrls.asaas} />
          <details className="payment-gateway-help">
            <summary>Onde pegar cada informação</summary>
            <ol>
              <li>
                No Asaas, abra <b>Integrações → Chaves de API</b> e gere uma chave. Para testar, use uma conta em
                sandbox.asaas.com e escolha "Sandbox".
              </li>
              <li>
                Em <b>Integrações → Webhooks</b>, adicione um webhook com a URL acima, versão v3, e os eventos de{' '}
                <b>cobrança</b> (recebida, confirmada, estornada).
              </li>
              <li>
                No campo <b>Token de autenticação</b>, invente um token (mínimo 12 caracteres) e cole o mesmo aqui.
              </li>
              <li>Cadastre uma chave Pix na conta do Asaas.</li>
            </ol>
          </details>
          <div className="store-tool-actions payment-gateway-actions">
            {view.asaas.configured && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (window.confirm('Desconectar a conta do Asaas?'))
                    void save({
                      pixProvider: draft.pixProvider === 'asaas' ? 'none' : draft.pixProvider,
                      asaas: { remove: true }
                    });
                }}
              >
                Desconectar
              </button>
            )}
            <button
              type="button"
              disabled={testing !== null || (!draft.asaasKey && !view.asaas.configured)}
              onClick={() => void test('asaas')}
            >
              {testing === 'asaas' ? 'Testando…' : 'Testar conexão'}
            </button>
          </div>
          {notice(testResult.asaas)}
        </section>
      )}

      <div className="store-tool-actions">
        <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
          {saving ? 'Salvando…' : 'Salvar gateways'}
        </button>
      </div>
      {notice(feedback)}

      <section className="store-tool-form">
        <div className="payment-gateway-head">
          <h2>Maquininha (Mercado Pago Point)</h2>
          {view.pointReady ? (
            <em className="store-tool-badge is-ok">{view.mercadoPago.terminalName || 'Escolhida'}</em>
          ) : (
            <em className="store-tool-badge is-muted">Sem maquininha</em>
          )}
        </div>
        <p className="payment-gateway-lead">
          Com a maquininha integrada, o PDV envia o valor do pedido direto para ela: o cliente passa o cartão e o pedido
          fica pago sozinho, sem digitar valor.
        </p>
        {!view.mercadoPago.configured ? (
          <p className="store-tool-hint">
            Conecte a conta do Mercado Pago acima (a mesma em que a maquininha está vinculada) para buscar as
            maquininhas.
          </p>
        ) : (
          <>
            <div className="store-tool-actions payment-gateway-actions">
              <button type="button" disabled={pointBusy} onClick={() => void loadTerminals()}>
                {pointBusy && !terminals ? 'Buscando…' : terminals ? 'Buscar de novo' : 'Buscar maquininhas'}
              </button>
              {view.pointReady && (
                <button type="button" disabled={pointBusy} onClick={() => void chooseTerminal(null)}>
                  Remover maquininha
                </button>
              )}
            </div>
            {terminals && terminals.length > 0 && (
              <ul className="payment-terminals">
                {terminals.map((terminal) => {
                  const chosen = terminal.id === view.mercadoPago.terminalId;
                  return (
                    <li key={terminal.id} className={chosen ? 'is-chosen' : ''}>
                      <div>
                        <strong>{terminalLabel(terminal.id)}</strong>
                        <small>
                          {terminal.operatingMode === 'PDV'
                            ? 'Modo PDV (integrada)'
                            : 'Modo avulso: será trocado para PDV'}
                        </small>
                      </div>
                      {chosen ? (
                        <em className="store-tool-badge is-ok">Em uso</em>
                      ) : (
                        <button type="button" disabled={pointBusy} onClick={() => void chooseTerminal(terminal)}>
                          Usar esta
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
        {notice(pointFeedback)}
      </section>
    </div>
  );
}
