import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import type { IfoodIntegrationStatus } from '../../types';
import { saveStoredValue, storageKey } from '../pdv/storage';
import { LoadingRows } from '../ui';

const STATUS_LABEL: Record<IfoodIntegrationStatus['status'], string> = {
  disconnected: 'Não vinculada',
  pending_code: 'Aguardando autorização',
  choose_merchant: 'Escolha a loja',
  waiting_permission: 'Liberando acesso',
  connected: 'Vinculada',
  reauth: 'Vincular de novo'
};

/** "há 12 s", "há 3 min" — o último polling costuma ser de segundos atrás. */
function since(iso: string | undefined, now: number) {
  if (!iso) return 'ainda não';
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return `há ${seconds} s`;
  if (seconds < 3600) return `há ${Math.round(seconds / 60)} min`;
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Integração com o iFood: a loja vincula o aplicativo do Delivery das Quebradas no Portal do Parceiro
 * (código de vínculo + código de autorização) e os pedidos do iFood passam a entrar no PDV.
 */
export function IfoodPanel({
  businessId,
  onBack,
  embedded = false
}: {
  businessId: string;
  onBack: () => void;
  /** Dentro da tela Integrações: o cabeçalho é o da tela. */
  embedded?: boolean;
}) {
  const [status, setStatus] = useState<IfoodIntegrationStatus | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [now, setNow] = useState(Date.now());

  // Enquanto a tela está aberta, o status (último polling, pedidos importados) se atualiza sozinho.
  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .ifoodStatus()
        .then((next) => {
          if (active) {
            setStatus(next);
            setError('');
          }
        })
        .catch((reason) => {
          if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível consultar a integração.');
        });
    void load();
    const refresh = window.setInterval(() => void load(), 15_000);
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
      window.clearInterval(clock);
    };
  }, []);

  const run = async (work: () => Promise<IfoodIntegrationStatus>, success: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setStatus(await work());
      setMessage(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível falar com o servidor.');
    } finally {
      setBusy(false);
    }
  };

  const finish = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () => api.finishIfoodLink(code.trim()),
      status?.ticketMode
        ? 'Loja vinculada. Os próximos pedidos do iFood entram no PDV em até 30 segundos.'
        : 'Loja vinculada. As próximas vendas do iFood passam a somar no CRM.'
    ).then(() => setCode(''));
  };

  const unlink = () => {
    if (
      !window.confirm(
        'Desvincular o iFood? As vendas novas do iFood deixam de entrar no sistema. As que já entraram continuam no histórico.'
      )
    )
      return;
    void run(
      () => api.unlinkIfood(),
      'iFood desvinculado. Para revogar de vez, remova o aplicativo em Portal do Parceiro → Aplicativos.'
    );
  };

  const toggleAutoAccept = async (autoAccept: boolean) => {
    if (!status) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.saveStorefrontSettings({ autoAcceptOrders: autoAccept });
      // O PDV deste computador guarda a mesma preferência: muda junto para não voltar ao valor antigo ao abrir.
      saveStoredValue(storageKey(businessId, 'auto_accept'), autoAccept);
      setStatus({ ...status, autoAccept });
      setMessage(
        autoAccept
          ? 'Aceite automático ligado: o pedido do iFood entra em preparo e é confirmado no iFood na hora.'
          : 'Aceite automático desligado: aceite os pedidos do iFood no PDV.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const codeExpired = status?.userCodeExpiresAt ? Date.parse(status.userCodeExpiresAt) <= now : false;
  const remaining = status?.userCodeExpiresAt
    ? Math.max(0, Math.round((Date.parse(status.userCodeExpiresAt) - now) / 1000))
    : 0;

  const ticket = Boolean(status?.ticketMode);
  const intro = ticket
    ? 'Os pedidos do iFood entram no mesmo quadro do PDV, vão para a cozinha e para a impressora. Aceitar, iniciar o preparo, despachar e cancelar no PDV também atualiza o iFood.'
    : 'Os pedidos do iFood não viram comanda: cada venda soma sozinha no CRM (Vendas por plataforma). Aceite e acompanhe os pedidos no Gestor de Pedidos do iFood, como de costume.';

  return (
    <section
      className={`operations-module store-tool ifood-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as CSSProperties}
    >
      {embedded ? (
        <p className="ifood-embedded-intro">{intro}</p>
      ) : (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Integrações</p>
          <h1>iFood</h1>
          <span>{intro}</span>
        </header>
      )}
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!status && !error && <LoadingRows />}
      {status && (
        <div className="ifood-layout">
          <div className="store-tool-form ifood-connection">
            <div className="ifood-connection-head">
              <span className="ifood-mark" aria-hidden="true">
                iFood
              </span>
              <div>
                <strong>{status.merchantName || 'Sua loja no iFood'}</strong>
                <small>
                  {status.merchantId ? `ID da loja ${status.merchantId}` : 'Vincule com o código do Portal do Parceiro'}
                </small>
              </div>
              <span className={`ifood-status is-${status.status}`}>{STATUS_LABEL[status.status]}</span>
            </div>

            {!status.serverReady && (
              <p className="ifood-notice" role="status">
                <b>Integração ainda não liberada neste servidor.</b> O administrador do sistema precisa cadastrar as
                credenciais do aplicativo iFood. Fale com o suporte.
              </p>
            )}

            {status.status === 'connected' && (
              <dl className="ifood-facts">
                <div>
                  <dt>Último polling</dt>
                  <dd className={status.lastPollOk === false ? 'is-bad' : ''}>
                    {since(status.lastPollAt, now)}
                    {status.lastPollOk === false ? ' · com falha' : ''}
                  </dd>
                </div>
                <div>
                  <dt>Pedidos recebidos</dt>
                  <dd>{status.ordersImported}</dd>
                </div>
                <div>
                  <dt>Vinculada em</dt>
                  <dd>{status.linkedAt ? new Date(status.linkedAt).toLocaleDateString('pt-BR') : '—'}</dd>
                </div>
              </dl>
            )}
            {status.lastError && status.status !== 'disconnected' && (
              <p className="ifood-notice is-bad" role="status">
                {status.lastError}
              </p>
            )}
            {status.status === 'connected' && !status.pollingEnabled && (
              <p className="ifood-notice" role="status">
                A busca de pedidos está desligada neste servidor (IFOOD_POLLING=0).
              </p>
            )}

            {(status.status === 'disconnected' ||
              status.status === 'reauth' ||
              (status.status === 'pending_code' && codeExpired)) && (
              <>
                <ol className="ifood-steps">
                  <li>
                    Gere o <b>código de vínculo</b> aqui.
                  </li>
                  <li>
                    Abra o <b>Portal do Parceiro</b> do iFood com o usuário da loja e autorize o aplicativo Delivery das
                    Quebradas com esse código.
                  </li>
                  <li>
                    O portal mostra um <b>código de autorização</b>: cole aqui para concluir.
                  </li>
                </ol>
                <div className="store-tool-actions">
                  <button
                    type="button"
                    className="store-tool-primary"
                    disabled={busy || !status.serverReady}
                    onClick={() => void run(() => api.startIfoodLink(), 'Código gerado. Ele vale 10 minutos.')}
                  >
                    {busy ? 'Gerando…' : status.status === 'reauth' ? 'Vincular de novo' : 'Gerar código de vínculo'}
                  </button>
                </div>
              </>
            )}

            {status.status === 'pending_code' && !codeExpired && (
              <form className="ifood-link" onSubmit={finish}>
                <div className="ifood-code">
                  <small>Código de vínculo</small>
                  <strong>{status.userCode}</strong>
                  <span>
                    Vale por mais {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
                  </span>
                </div>
                {status.verificationUrlComplete && (
                  <a className="ifood-portal" href={status.verificationUrlComplete} target="_blank" rel="noreferrer">
                    Abrir o Portal do Parceiro e autorizar
                  </a>
                )}
                <label className="ifood-field">
                  <span>Código de autorização mostrado pelo portal</span>
                  <input
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="Ex.: ABCD-EFGH"
                    autoComplete="off"
                    maxLength={64}
                    required
                  />
                </label>
                <div className="store-tool-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => api.unlinkIfood(), 'Vínculo cancelado.')}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="store-tool-primary" disabled={busy || !code.trim()}>
                    {busy ? 'Vinculando…' : 'Concluir vínculo'}
                  </button>
                </div>
              </form>
            )}

            {status.status === 'choose_merchant' && (
              <div className="ifood-link">
                <label className="ifood-field">
                  <span>Seu usuário tem mais de uma loja no iFood. Qual delas é esta?</span>
                  <select value={merchantId} onChange={(event) => setMerchantId(event.target.value)}>
                    <option value="">Escolha a loja</option>
                    {status.merchants?.map((merchant) => (
                      <option key={merchant.id} value={merchant.id}>
                        {merchant.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="store-tool-actions">
                  <button
                    type="button"
                    className="store-tool-primary"
                    disabled={busy || !merchantId}
                    onClick={() =>
                      void run(
                        () => api.chooseIfoodMerchant(merchantId),
                        status?.ticketMode
                          ? 'Loja escolhida. Os pedidos dela entram no PDV.'
                          : 'Loja escolhida. As vendas dela somam no CRM.'
                      )
                    }
                  >
                    Usar esta loja
                  </button>
                </div>
              </div>
            )}

            {status.status === 'waiting_permission' && (
              <p className="ifood-notice" role="status">
                Autorização recebida. O iFood pode levar até 10 minutos para liberar a loja; o sistema confere sozinho e
                começa a receber os pedidos.
              </p>
            )}

            {(status.status === 'connected' ||
              status.status === 'waiting_permission' ||
              status.status === 'choose_merchant') && (
              <div className="store-tool-actions">
                <button type="button" className="ifood-unlink" disabled={busy} onClick={unlink}>
                  Desvincular
                </button>
              </div>
            )}
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>

          <aside className="ifood-side">
            {ticket && (
              <div className="store-tool-form">
                <strong>Aceite dos pedidos</strong>
                <div className="store-tool-checks">
                  <label>
                    <input
                      type="checkbox"
                      checked={status.autoAccept}
                      disabled={busy}
                      onChange={(event) => void toggleAutoAccept(event.target.checked)}
                    />{' '}
                    Aceitar pedidos automaticamente
                  </label>
                </div>
                <p className="store-tool-hint">
                  É o mesmo botão do PDV. Ligado, o pedido do iFood já entra em preparo e é confirmado no iFood.
                  Desligado, aceite pelo PDV dentro do prazo do iFood, ou o próprio iFood cancela o pedido.
                </p>
              </div>
            )}
            <div className="store-tool-form">
              <strong>Antes de começar</strong>
              <p className="store-tool-hint">
                O aplicativo do Delivery das Quebradas precisa estar <b>homologado pelo iFood</b> para receber pedidos
                reais. Enquanto a homologação não termina, só lojas de teste do iFood funcionam.
              </p>
              {ticket ? (
                <p className="store-tool-hint">
                  O iFood avisa o cliente das mudanças de etapa e dos cancelamentos. Pedidos pagos online aparecem como
                  "Pago online no iFood"; os demais mostram o que cobrar na entrega, com o troco.
                </p>
              ) : (
                <p className="store-tool-hint">
                  Pedido cancelado no iFood sai da soma sozinho. O iFood não envia o telefone do cliente, então as
                  vendas aparecem no gráfico de plataformas, mas não viram clientes no funil.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
