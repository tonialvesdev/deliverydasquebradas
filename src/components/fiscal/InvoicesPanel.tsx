import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  api,
  type FiscalInvoiceView,
  type FiscalOrderView,
  type FiscalSettingsPayload,
  type FiscalSettingsView,
  type NfcePaymentCode
} from '../../services/api/client';
import type { MenuProduct } from '../../types';
import { LoadingRows } from '../ui';
import { SuccessCheck } from '../SuccessCheck';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const PAYMENT_LABEL: Record<NfcePaymentCode, string> = {
  '01': 'Dinheiro',
  '03': 'Cartão de crédito',
  '04': 'Cartão de débito',
  '17': 'Pix',
  '99': 'Outros'
};
const STATUS: Record<FiscalInvoiceView['status'], { label: string; tone: string }> = {
  authorized: { label: 'Autorizada', tone: 'ok' },
  processing: { label: 'Em processamento', tone: 'paused' },
  rejected: { label: 'Rejeitada', tone: 'error' },
  cancelled: { label: 'Cancelada', tone: 'muted' },
  error: { label: 'Não emitida', tone: 'error' }
};

/** Forma de pagamento sugerida para a nota (o servidor faz a mesma conta se não vier nenhuma). */
function suggestedPayment(order: FiscalOrderView, cardCode: '03' | '04'): NfcePaymentCode {
  if (order.payment === 'pix') return '17';
  if (order.payment === 'card')
    return /d[ée]bito/i.test(order.paymentLabel ?? '')
      ? '04'
      : /cr[ée]dito/i.test(order.paymentLabel ?? '')
        ? '03'
        : cardCode;
  return /a confirmar/i.test(order.paymentLabel ?? '') ? '99' : '01';
}

type Draft = FiscalSettingsPayload;
const draftOf = (settings: FiscalSettingsView): Draft => ({
  environment: settings.environment,
  token: '',
  cnpj: settings.cnpj,
  defaultNcm: settings.defaultNcm,
  productNcm: settings.productNcm,
  cfop: settings.cfop,
  icmsSituation: settings.icmsSituation,
  cardCode: settings.cardCode,
  autoIssue: settings.autoIssue
});

/** Notas fiscais ao consumidor (NFC-e) emitidas pela Focus NFe a partir dos pedidos. */
export function InvoicesPanel({ onBack, canConfigure }: { onBack: () => void; canConfigure: boolean }) {
  const [settings, setSettings] = useState<FiscalSettingsView | null>(null);
  const [data, setData] = useState<{ invoices: FiscalInvoiceView[]; orders: FiscalOrderView[] } | null>(null);
  const [products, setProducts] = useState<MenuProduct[]>([]);
  const [tab, setTab] = useState<'orders' | 'settings'>('orders');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  // Mensagem de sucesso ganha o check animado (as de erro usam o mesmo lugar).
  const [okMessage, setOkMessage] = useState('');
  const succeed = (text: string) => {
    setMessage(text);
    setOkMessage(text);
  };
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState('');
  const [issuing, setIssuing] = useState<{ orderId: string; cpf: string; paymentCode: NfcePaymentCode } | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; justification: string } | null>(null);

  const load = () =>
    api
      .fiscalInvoices()
      .then(setData)
      .catch((error) => {
        setData({ invoices: [], orders: [] });
        setMessage(error instanceof Error ? error.message : 'Não foi possível carregar as notas.');
      });

  useEffect(() => {
    api
      .fiscalSettings()
      .then((value) => {
        setSettings(value);
        setDraft(draftOf(value));
        if (!value.configured && canConfigure) setTab('settings');
      })
      .catch((error) =>
        setMessage(error instanceof Error ? error.message : 'Não foi possível carregar a configuração fiscal.')
      );
    void load();
    api
      .storefrontAdmin()
      .then((value) => setProducts(value.products))
      .catch(() => setProducts([]));
  }, [canConfigure]);

  /** Nota que vale para cada pedido: a mais recente (autorizada, em processamento ou a última tentativa). */
  const invoiceOf = useMemo(() => {
    const map = new Map<string, FiscalInvoiceView>();
    for (const invoice of [...(data?.invoices ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const current = map.get(invoice.orderId);
      if (!current || current.status !== 'authorized' || invoice.status === 'cancelled')
        map.set(invoice.orderId, invoice);
    }
    return map;
  }, [data]);

  const replaceInvoice = (invoice: FiscalInvoiceView) =>
    setData(
      (current) =>
        current && { ...current, invoices: [invoice, ...current.invoices.filter((item) => item.id !== invoice.id)] }
    );

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setBusy('settings');
    setFormError('');
    setMessage('');
    try {
      const saved = await api.saveFiscalSettings(draft);
      setSettings(saved);
      setDraft(draftOf(saved));
      succeed(
        saved.environment === 'producao'
          ? 'Configuração salva. As notas agora saem em produção, com valor fiscal.'
          : 'Configuração salva. As notas saem em homologação (teste, sem valor fiscal).'
      );
      setTab('orders');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy('');
    }
  };

  const issue = async (event: FormEvent) => {
    event.preventDefault();
    if (!issuing) return;
    setBusy(issuing.orderId);
    setMessage('');
    try {
      const invoice = await api.issueInvoice(issuing.orderId, {
        cpf: issuing.cpf.trim() || undefined,
        paymentCode: issuing.paymentCode
      });
      replaceInvoice(invoice);
      setIssuing(null);
      (invoice.status === 'authorized' ? succeed : setMessage)(
        invoice.status === 'authorized'
          ? `NFC-e do pedido #${invoice.orderNumber} autorizada.`
          : `Pedido #${invoice.orderNumber}: ${STATUS[invoice.status].label.toLowerCase()}${invoice.message ? `. ${invoice.message}` : '.'}`
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível emitir a nota.');
    } finally {
      setBusy('');
    }
  };

  const refresh = async (invoice: FiscalInvoiceView) => {
    setBusy(invoice.id);
    setMessage('');
    try {
      replaceInvoice(await api.refreshInvoice(invoice.id));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível consultar a nota.');
    } finally {
      setBusy('');
    }
  };

  const cancel = async (event: FormEvent) => {
    event.preventDefault();
    if (!cancelling) return;
    setBusy(cancelling.id);
    setMessage('');
    try {
      const invoice = await api.cancelInvoice(cancelling.id, cancelling.justification);
      replaceInvoice(invoice);
      setCancelling(null);
      succeed(`NFC-e do pedido #${invoice.orderNumber} cancelada.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível cancelar a nota.');
    } finally {
      setBusy('');
    }
  };

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setFormError('');
  };

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Controle fiscal</p>
        <h1>Notas fiscais (NFC-e)</h1>
        <span>
          Nota fiscal ao consumidor emitida a partir dos pedidos, pela Focus NFe. Emita na hora do pedido ou deixe sair
          sozinha ao finalizar.
        </span>
      </header>

      <div className="store-tool-tabs">
        <button type="button" className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>
          Pedidos e notas
        </button>
        {canConfigure && (
          <button type="button" className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
            Configuração
          </button>
        )}
        {settings && (
          <em className={`store-tool-badge ${settings.environment === 'producao' ? 'is-ok' : 'is-paused'}`}>
            {settings.environment === 'producao' ? 'Produção' : 'Homologação (teste)'}
          </em>
        )}
      </div>
      {message && (
        <p className={`store-tool-message${message === okMessage ? ' is-success' : ''}`} role="status">
          {message === okMessage && <SuccessCheck />}
          {message}
        </p>
      )}

      {tab === 'settings' && draft && (
        <form className="store-tool-form" onSubmit={saveSettings}>
          <h2>Configuração fiscal</h2>
          <ol className="invoice-steps">
            <li>
              Crie a conta na{' '}
              <a href="https://focusnfe.com.br" target="_blank" rel="noreferrer">
                Focus NFe
              </a>{' '}
              e cadastre a empresa com o certificado digital A1 e o CSC (código de segurança do contribuinte, gerado no
              site da SEFAZ do seu estado).
            </li>
            <li>Copie o token da API (de homologação para testar; de produção para valer) e cole abaixo.</li>
            <li>
              Confira com o seu contador o NCM, o CFOP e o CSOSN/CST dos produtos. Emita algumas notas em homologação
              antes de passar para produção.
            </li>
          </ol>
          <div className="store-tool-grid">
            <fieldset className="store-tool-segmented">
              <legend>Ambiente</legend>
              {(['homologacao', 'producao'] as const).map((environment) => (
                <label key={environment} className={draft.environment === environment ? 'active' : ''}>
                  <input
                    type="radio"
                    name="environment"
                    checked={draft.environment === environment}
                    onChange={() => update({ environment })}
                  />
                  {environment === 'producao' ? 'Produção (vale de verdade)' : 'Homologação (teste)'}
                </label>
              ))}
            </fieldset>
            <label>
              <span>CNPJ da loja</span>
              <input
                value={draft.cnpj}
                onChange={(event) => update({ cnpj: event.target.value })}
                inputMode="numeric"
                placeholder="00.000.000/0001-00"
              />
            </label>
            <label>
              <span>Token da Focus NFe</span>
              <input
                type="password"
                value={draft.token}
                onChange={(event) => update({ token: event.target.value })}
                placeholder={settings?.tokenHint ? `${settings.tokenHint} · vazio mantém o atual` : 'Cole o token aqui'}
                autoComplete="off"
              />
            </label>
            <label>
              <span>NCM padrão</span>
              <input
                value={draft.defaultNcm}
                onChange={(event) => update({ defaultNcm: event.target.value })}
                inputMode="numeric"
                placeholder="21069090"
              />
            </label>
            <label>
              <span>CFOP</span>
              <input
                value={draft.cfop}
                onChange={(event) => update({ cfop: event.target.value })}
                inputMode="numeric"
                placeholder="5102"
              />
            </label>
            <label>
              <span>CSOSN / CST do ICMS</span>
              <input
                value={draft.icmsSituation}
                onChange={(event) => update({ icmsSituation: event.target.value })}
                inputMode="numeric"
                placeholder="102"
              />
            </label>
            <label>
              <span>Cartão sem tipo informado</span>
              <select
                value={draft.cardCode}
                onChange={(event) => update({ cardCode: event.target.value as '03' | '04' })}
              >
                <option value="03">Crédito</option>
                <option value="04">Débito</option>
              </select>
            </label>
          </div>
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={draft.autoIssue}
                onChange={(event) => update({ autoIssue: event.target.checked })}
              />{' '}
              Emitir sozinho quando o pedido for finalizado
            </label>
          </div>
          {products.length > 0 && (
            <details className="invoice-ncm">
              <summary>
                NCM por produto <small>só onde for diferente do padrão</small>
              </summary>
              <div className="invoice-ncm-list">
                {products.map((product) => (
                  <label key={product.id}>
                    <span>
                      {product.name}
                      <small>{product.category}</small>
                    </span>
                    <input
                      value={draft.productNcm[product.id] ?? ''}
                      onChange={(event) =>
                        update({ productNcm: { ...draft.productNcm, [product.id]: event.target.value } })
                      }
                      inputMode="numeric"
                      placeholder={draft.defaultNcm}
                    />
                  </label>
                ))}
              </div>
            </details>
          )}
          {formError && (
            <p className="store-tool-error" role="alert">
              {formError}
            </p>
          )}
          <div className="store-tool-actions">
            <button type="submit" className="store-tool-primary" disabled={busy === 'settings'}>
              {busy === 'settings' ? 'Salvando…' : 'Salvar configuração'}
            </button>
          </div>
        </form>
      )}

      {tab === 'orders' && (
        <>
          {settings && !settings.configured && (
            <p className="store-tool-empty ui-empty">
              <strong>Falta configurar.</strong>{' '}
              {canConfigure
                ? 'Abra a aba Configuração e informe o CNPJ e o token da Focus NFe.'
                : 'Peça ao dono ou gerente para configurar as notas fiscais.'}
            </p>
          )}
          {!data && <LoadingRows label="Carregando pedidos e notas…" />}
          {data?.orders.length === 0 && (
            <p className="store-tool-empty ui-empty">
              <strong>Nenhum pedido nos últimos 7 dias.</strong> Os pedidos aparecem aqui para emitir a nota.
            </p>
          )}
          {data && data.orders.length > 0 && (
            <div className="invoice-list">
              {data.orders.map((order) => {
                const invoice = invoiceOf.get(order.id);
                const status = invoice ? STATUS[invoice.status] : null;
                const canIssue =
                  settings?.configured &&
                  !order.totalPending &&
                  (!invoice ||
                    invoice.status === 'rejected' ||
                    invoice.status === 'error' ||
                    invoice.status === 'cancelled');
                return (
                  <article key={order.id} className="invoice-row">
                    <div className="invoice-order">
                      <strong>Pedido #{order.orderNumber}</strong>
                      <small>
                        {order.customerName} · {when(order.createdAt)} ·{' '}
                        {order.totalPending ? 'valor a confirmar' : money(order.total)}
                      </small>
                    </div>
                    <div className="invoice-state">
                      {status ? (
                        <em className={`store-tool-badge is-${status.tone}`}>
                          {status.label}
                          {invoice?.environment === 'homologacao' && invoice.status === 'authorized' ? ' (teste)' : ''}
                        </em>
                      ) : (
                        <em className="store-tool-badge is-muted">Sem nota</em>
                      )}
                      {invoice?.number && (
                        <small>
                          Nº {invoice.number}
                          {invoice.series ? ` · série ${invoice.series}` : ''}
                        </small>
                      )}
                    </div>
                    <div className="store-tool-row-actions">
                      {invoice?.danfeUrl && invoice.status !== 'error' && (
                        <a className="invoice-link" href={invoice.danfeUrl} target="_blank" rel="noreferrer">
                          Ver DANFE
                        </a>
                      )}
                      {invoice?.status === 'processing' && (
                        <button type="button" disabled={busy === invoice.id} onClick={() => void refresh(invoice)}>
                          Atualizar
                        </button>
                      )}
                      {invoice?.status === 'authorized' && (
                        <button
                          type="button"
                          className="danger-text"
                          onClick={() => setCancelling({ id: invoice.id, justification: '' })}
                        >
                          Cancelar nota
                        </button>
                      )}
                      {canIssue && (
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            setIssuing({
                              orderId: order.id,
                              cpf: '',
                              paymentCode: suggestedPayment(order, settings!.cardCode)
                            })
                          }
                        >
                          {invoice ? 'Emitir de novo' : 'Emitir NFC-e'}
                        </button>
                      )}
                    </div>
                    {invoice?.message && invoice.status !== 'authorized' && (
                      <p className="invoice-message">{invoice.message}</p>
                    )}
                    {issuing?.orderId === order.id && (
                      <form className="invoice-inline" onSubmit={issue}>
                        <label>
                          <span>CPF na nota (opcional)</span>
                          <input
                            value={issuing.cpf}
                            onChange={(event) => setIssuing({ ...issuing, cpf: event.target.value })}
                            inputMode="numeric"
                            placeholder="000.000.000-00"
                            autoFocus
                          />
                        </label>
                        <label>
                          <span>Pagamento</span>
                          <select
                            value={issuing.paymentCode}
                            onChange={(event) =>
                              setIssuing({ ...issuing, paymentCode: event.target.value as NfcePaymentCode })
                            }
                          >
                            {(Object.keys(PAYMENT_LABEL) as NfcePaymentCode[]).map((code) => (
                              <option key={code} value={code}>
                                {PAYMENT_LABEL[code]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="store-tool-actions">
                          <button type="button" onClick={() => setIssuing(null)} disabled={busy === order.id}>
                            Voltar
                          </button>
                          <button type="submit" className="store-tool-primary" disabled={busy === order.id}>
                            {busy === order.id ? 'Emitindo…' : 'Emitir'}
                          </button>
                        </div>
                      </form>
                    )}
                    {cancelling && invoice?.id === cancelling.id && (
                      <form className="invoice-inline" onSubmit={cancel}>
                        <label className="wide">
                          <span>Motivo do cancelamento (mínimo 15 letras)</span>
                          <input
                            value={cancelling.justification}
                            onChange={(event) => setCancelling({ ...cancelling, justification: event.target.value })}
                            maxLength={255}
                            placeholder="Pedido cancelado a pedido do cliente"
                            autoFocus
                          />
                        </label>
                        <div className="store-tool-actions">
                          <button type="button" onClick={() => setCancelling(null)} disabled={busy === cancelling.id}>
                            Voltar
                          </button>
                          <button
                            type="submit"
                            className="store-tool-primary"
                            disabled={busy === cancelling.id || cancelling.justification.trim().length < 15}
                          >
                            {busy === cancelling.id ? 'Cancelando…' : 'Cancelar nota'}
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <p className="store-tool-hint">
            A maioria dos estados aceita cancelar a NFC-e só até 30 minutos depois de autorizada. Nota rejeitada pode
            ser emitida de novo depois de corrigir o motivo (NCM, CSOSN, dados da loja na Focus NFe).
          </p>
        </>
      )}
    </section>
  );
}
