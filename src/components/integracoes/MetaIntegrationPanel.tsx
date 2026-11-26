import { useEffect, useState } from 'react';
import type { MetaIntegrationStatus } from '../../types';
import { api } from '../../services/api/client';
import { Icon } from '../Icon';

const emptyStatus: MetaIntegrationStatus = {
  configured: false,
  serverReady: false,
  missing: [],
  leadWebhookActive: false,
  capiReady: false,
  eventsSent: 0,
  leadsReceived: 0,
  webhookPath: '/api/meta/webhook'
};

/** Eventos que o cardápio digital marca (Pixel e, com token, também pelo servidor). */
const TRACKED_EVENTS: { name: string; when: string }[] = [
  { name: 'PageView', when: 'Cliente abriu o cardápio' },
  { name: 'ViewContent', when: 'Abriu um produto com opções' },
  { name: 'AddToCart', when: 'Colocou um item no carrinho' },
  { name: 'InitiateCheckout', when: 'Foi para o fechamento do pedido' },
  { name: 'AddPaymentInfo', when: 'Fez o pedido e escolheu como pagar' },
  { name: 'Purchase', when: 'Pagamento online confirmado ou, se não pagou antes, pedido entregue/retirado' }
];

const formatDate = (value?: string) => (value ? new Date(value).toLocaleString('pt-BR') : '');

function StateMark({ ready, label }: { ready: boolean; label: string }) {
  return (
    <span className={`meta-state-mark ${ready ? 'is-ready' : ''}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * Pixel da Meta e Conversions API da loja. O ID do Pixel já liga o rastreamento no cardápio
 * digital; o token (opcional) faz o servidor mandar os mesmos eventos de volta à Meta.
 */
export function MetaIntegrationPanel() {
  const [status, setStatus] = useState<MetaIntegrationStatus>(emptyStatus);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pixelId, setPixelId] = useState('');
  const [pageId, setPageId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [testEventCode, setTestEventCode] = useState('');
  const [feedback, setFeedback] = useState('');

  const apply = (next: MetaIntegrationStatus) => {
    setStatus(next);
    setPixelId(next.pixelId || '');
    setPageId(next.pageId || '');
    setTestEventCode(next.testEventCode || '');
  };

  useEffect(() => {
    let active = true;
    api
      .metaStatus()
      .then((next) => active && apply(next))
      .catch(
        (error) =>
          active && setFeedback(error instanceof Error ? error.message : 'Não foi possível consultar a integração.')
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const run = async (action: () => Promise<string | void>) => {
    setSaving(true);
    setFeedback('');
    try {
      const message = await action();
      if (message) setFeedback(message);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível concluir. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      const next = await api.connectMeta({ pixelId, pageId, accessToken, testEventCode });
      apply(next);
      setAccessToken('');
      setEditing(false);
      return next.capiReady
        ? 'Pixel salvo. Os eventos saem pelo cardápio e pelo servidor (Conversions API).'
        : 'Pixel salvo. Os eventos já saem pelo cardápio; informe o token para enviar também pelo servidor.';
    });
  };

  const sendTest = () =>
    run(async () => {
      const result = await api.sendMetaTestEvent();
      setStatus(result.status);
      return result.testEventCode
        ? `Evento de teste aceito pela Meta. Confira em Gerenciador de Eventos › Testar eventos (código ${result.testEventCode}).`
        : 'Evento aceito pela Meta. Para vê-lo na hora em "Testar eventos", informe o código de teste.';
    });

  const removeToken = () => {
    if (!window.confirm('Parar de enviar os eventos pelo servidor? O Pixel continua no cardápio.')) return;
    void run(async () => {
      apply(await api.removeMetaConversionsToken());
      return 'Token removido. Os eventos agora saem só pelo Pixel do navegador.';
    });
  };

  const disconnect = () => {
    if (!window.confirm('Tirar o Pixel do cardápio e parar de enviar eventos e receber leads da Meta?')) return;
    void run(async () => {
      apply(await api.disconnectMeta());
      setAccessToken('');
      setEditing(false);
      return 'Integração desconectada. Os leads já importados foram preservados.';
    });
  };

  const copyWebhook = async () => {
    const value = status.webhookUrl || status.webhookPath;
    try {
      await navigator.clipboard.writeText(value);
      setFeedback('Endereço do webhook copiado.');
    } catch {
      setFeedback(`Webhook: ${value}`);
    }
  };

  if (loading)
    return (
      <section className="meta-integration-card is-loading" aria-label="Carregando integração Meta">
        <div className="meta-brand-mark">M</div>
        <div>
          <strong>Meta Pixel e Conversions API</strong>
          <span>Verificando configuração…</span>
        </div>
      </section>
    );

  const showForm = !status.configured || editing;

  return (
    <section className={`meta-integration-card ${status.configured ? 'is-connected' : ''}`}>
      <header>
        <div className="meta-integration-title">
          <span className="meta-brand-mark" aria-hidden="true">
            M
          </span>
          <div>
            <h3>Meta Pixel e Conversions API</h3>
            <p>
              Mede quem veio dos seus anúncios do Facebook e Instagram e devolve à Meta cada pedido feito, para ela
              mostrar o anúncio a quem tem mais chance de pedir.
            </p>
          </div>
        </div>
        <span className={`meta-connection-badge ${status.configured ? 'is-ready' : ''}`}>
          {status.configured ? (status.capiReady ? 'Pixel + servidor' : 'Só Pixel') : 'Não conectado'}
        </span>
      </header>

      <div className="meta-status-grid">
        <article>
          <StateMark ready={status.configured} label="Pixel no cardápio" />
          <strong>{status.pixelName || 'Aguardando o ID'}</strong>
          <small>{status.pixelId ? `Dataset ${status.pixelId}` : 'Rastreamento no navegador do cliente'}</small>
        </article>
        <article>
          <StateMark ready={status.capiReady} label="Envio pelo servidor" />
          <strong>
            {status.capiReady
              ? status.eventsSent
                ? `${status.eventsSent.toLocaleString('pt-BR')} evento${status.eventsSent === 1 ? '' : 's'} enviado${status.eventsSent === 1 ? '' : 's'}`
                : 'Pronto, aguardando eventos'
              : 'Sem token'}
          </strong>
          <small>
            {status.lastEventAt
              ? `Último: ${status.lastEventName} em ${formatDate(status.lastEventAt)}`
              : 'Conversions API, mesmo com bloqueador'}
          </small>
        </article>
        <article>
          <StateMark ready={status.leadWebhookActive} label="Leads da Meta" />
          <strong>{status.leadWebhookActive ? 'Webhook ativo' : 'Página não conectada'}</strong>
          <small>
            {status.leadsReceived
              ? `${status.leadsReceived} lead${status.leadsReceived === 1 ? '' : 's'} recebido${status.leadsReceived === 1 ? '' : 's'}`
              : 'Formulários instantâneos (opcional)'}
          </small>
        </article>
      </div>

      {status.lastEventError && (
        <div className="meta-server-notice is-error" role="alert">
          <strong>A Meta recusou o último envio ({formatDate(status.lastEventErrorAt)})</strong>
          <span>{status.lastEventError}</span>
        </div>
      )}

      {status.configured && !editing && (
        <div className="meta-connection-details">
          <div>
            <span>Pixel/Dataset</span>
            <strong>{status.pixelId}</strong>
          </div>
          <div>
            <span>Token da Conversions API</span>
            <strong>{status.capiTokenHint || 'Não informado'}</strong>
          </div>
          <div>
            <span>Código de teste</span>
            <strong>{status.testEventCode || 'Desligado'}</strong>
          </div>
          {status.pageId && (
            <div>
              <span>Página (Lead Ads)</span>
              <strong>{status.pageName || status.pageId}</strong>
            </div>
          )}
          {status.pageId && (
            <div>
              <span>Último lead</span>
              <strong>{formatDate(status.lastLeadAt) || 'Nenhum recebido'}</strong>
            </div>
          )}
          <div className="meta-connection-actions">
            {status.capiReady && (
              <button type="button" disabled={saving} onClick={sendTest}>
                Enviar evento de teste
              </button>
            )}
            <button type="button" disabled={saving} onClick={() => setEditing(true)}>
              {status.capiReady ? 'Editar' : 'Adicionar token'}
            </button>
            {status.leadWebhookActive && (
              <button type="button" onClick={copyWebhook}>
                Copiar webhook
              </button>
            )}
            {status.capiReady && (
              <button type="button" disabled={saving} onClick={removeToken}>
                Remover token
              </button>
            )}
            <button type="button" className="is-danger" disabled={saving} onClick={disconnect}>
              Desconectar
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form className="meta-connect-form" onSubmit={save}>
          <div className="meta-form-heading">
            <strong>{status.configured ? 'Editar a integração' : 'Conectar o Pixel da loja'}</strong>
            <span>Os dados ficam no Gerenciador de Eventos da Meta: Fontes de dados › seu Pixel › Configurações.</span>
          </div>
          <label>
            <span>ID do Pixel ou Dataset</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ex.: 123456789012345"
              value={pixelId}
              onChange={(event) => setPixelId(event.target.value.replace(/\D/g, ''))}
              required
            />
          </label>
          <label>
            <span>
              Código de teste <small>opcional</small>
            </span>
            <input
              autoComplete="off"
              placeholder="Ex.: TEST12345"
              value={testEventCode}
              onChange={(event) => setTestEventCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
          </label>
          <label className="meta-token-field">
            <span>
              Token da Conversions API <small>opcional, liga o envio pelo servidor</small>
            </span>
            <input
              type="password"
              autoComplete="new-password"
              placeholder={
                status.capiReady
                  ? `Deixe em branco para manter o atual (${status.capiTokenHint})`
                  : 'Configurações do Pixel › Conversions API › Gerar token de acesso'
              }
              value={accessToken}
              onChange={(event) => setAccessToken(event.target.value)}
            />
          </label>
          {(status.serverReady || status.pageId) && (
            <label className="meta-token-field">
              <span>
                ID da Página <small>opcional, para receber os Lead Ads no CRM</small>
              </span>
              <input
                inputMode="numeric"
                autoComplete="off"
                placeholder="Só se usar formulários instantâneos"
                value={pageId}
                onChange={(event) => setPageId(event.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}
          <div className="meta-form-actions">
            <button type="submit" disabled={saving || pixelId.length < 8}>
              {saving ? 'Verificando…' : accessToken ? 'Verificar e salvar' : 'Salvar'}
            </button>
            {editing && (
              <button
                type="button"
                className="secondary"
                disabled={saving}
                onClick={() => {
                  apply(status);
                  setEditing(false);
                  setAccessToken('');
                  setFeedback('');
                }}
              >
                Cancelar
              </button>
            )}
          </div>
          <p className="meta-security-note">
            <span aria-hidden="true">
              <Icon name="shield" />
            </span>{' '}
            O token vai direto para o servidor, fica criptografado e nunca volta ao navegador. Com o token, a Meta
            confere se ele tem acesso ao Pixel antes de salvar.
          </p>
        </form>
      )}

      <div className="meta-events">
        <strong>O que o cardápio digital envia</strong>
        <ul>
          {TRACKED_EVENTS.map((item) => (
            <li key={item.name}>
              <code>{item.name}</code>
              <span>{item.when}</span>
            </li>
          ))}
        </ul>
        <small>
          Cada evento sai pelo Pixel e, com o token, também pelo servidor com o mesmo identificador: a Meta junta os
          dois e conta uma vez só. Pedido cancelado não vira compra. Telefone, nome e cidade do cliente vão só no pedido
          e na compra, sempre embaralhados (hash SHA-256). Avise na política de privacidade do seu cardápio que você usa
          o Pixel da Meta.
        </small>
      </div>

      {feedback && (
        <p className="meta-feedback" role="status">
          {feedback}
        </p>
      )}
    </section>
  );
}
