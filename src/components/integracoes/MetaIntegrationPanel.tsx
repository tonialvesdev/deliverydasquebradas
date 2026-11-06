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
  leadsReceived: 0,
  webhookPath: '/api/meta/webhook'
};

function StateMark({ ready, label }: { ready: boolean; label: string }) {
  return (
    <span className={`meta-state-mark ${ready ? 'is-ready' : ''}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  );
}

export function MetaIntegrationPanel() {
  const [status, setStatus] = useState<MetaIntegrationStatus>(emptyStatus);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pixelId, setPixelId] = useState('');
  const [pageId, setPageId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    api
      .metaStatus()
      .then((next) => {
        if (!active) return;
        setStatus(next);
        setPixelId(next.pixelId || '');
        setPageId(next.pageId || '');
      })
      .catch(
        (error) =>
          active && setFeedback(error instanceof Error ? error.message : 'Não foi possível consultar a integração.')
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const connect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFeedback('');
    try {
      const next = await api.connectMeta({ pixelId, pageId, accessToken });
      setStatus(next);
      setAccessToken('');
      setEditing(false);
      setFeedback('Conta Meta verificada e conectada com segurança.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível conectar a Meta.');
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Desconectar o Pixel e interromper a entrada de novos leads da Meta?')) return;
    setSaving(true);
    setFeedback('');
    try {
      const next = await api.disconnectMeta();
      setStatus(next);
      setPixelId('');
      setPageId('');
      setAccessToken('');
      setEditing(false);
      setFeedback('Integração desconectada. Os leads já importados foram preservados.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível desconectar a Meta.');
    } finally {
      setSaving(false);
    }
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

  return (
    <section className={`meta-integration-card ${status.configured ? 'is-connected' : ''}`}>
      <header>
        <div className="meta-integration-title">
          <span className="meta-brand-mark" aria-hidden="true">
            M
          </span>
          <div>
            <h3>Meta Pixel e Conversions API</h3>
            <p>Receba leads no CRM e devolva à Meta as conversões que realmente aconteceram.</p>
          </div>
        </div>
        <span className={`meta-connection-badge ${status.configured ? 'is-ready' : ''}`}>
          {status.configured ? 'Conectado' : 'Não conectado'}
        </span>
      </header>

      <div className="meta-data-flow" aria-label="Fluxo dos dados">
        <div>
          <i>1</i>
          <span>
            <strong>Site e anúncios</strong>
            <small>capturam o interesse</small>
          </span>
        </div>
        <b aria-hidden="true">→</b>
        <div>
          <i>2</i>
          <span>
            <strong>MaisPedidos CRM</strong>
            <small>recebe e qualifica</small>
          </span>
        </div>
        <b aria-hidden="true">→</b>
        <div>
          <i>3</i>
          <span>
            <strong>Conversions API</strong>
            <small>informa o resultado</small>
          </span>
        </div>
      </div>

      <div className="meta-status-grid">
        <article>
          <StateMark ready={status.configured} label="Pixel do site" />
          <strong>{status.pixelName || 'Aguardando Pixel'}</strong>
          <small>{status.pixelId ? `Dataset ${status.pixelId}` : 'Rastreamento do navegador'}</small>
        </article>
        <article>
          <StateMark ready={status.leadWebhookActive} label="Leads da Meta" />
          <strong>{status.leadWebhookActive ? 'Webhook ativo' : 'Página não conectada'}</strong>
          <small>
            {status.leadsReceived
              ? `${status.leadsReceived} lead${status.leadsReceived === 1 ? '' : 's'} recebido${status.leadsReceived === 1 ? '' : 's'}`
              : 'Formulários instantâneos'}
          </small>
        </article>
        <article>
          <StateMark ready={status.capiReady} label="Retorno de conversões" />
          <strong>{status.capiReady ? 'Servidor preparado' : 'Aguardando conexão'}</strong>
          <small>CRM → Meta, sem token no navegador</small>
        </article>
      </div>

      {!status.serverReady && (
        <div className="meta-server-notice">
          <strong>Configuração do servidor pendente</strong>
          <span>
            O administrador precisa cadastrar o aplicativo Meta, o domínio HTTPS, a chave de criptografia e o token de
            verificação do webhook.
          </span>
        </div>
      )}

      {status.configured && !editing && (
        <div className="meta-connection-details">
          <div>
            <span>Pixel/Dataset</span>
            <strong>{status.pixelId}</strong>
          </div>
          <div>
            <span>Página</span>
            <strong>{status.pageName || status.pageId || 'Não conectada'}</strong>
          </div>
          <div>
            <span>Último lead</span>
            <strong>
              {status.lastLeadAt ? new Date(status.lastLeadAt).toLocaleString('pt-BR') : 'Nenhum recebido'}
            </strong>
          </div>
          <div className="meta-connection-actions">
            <button type="button" onClick={copyWebhook}>
              Copiar webhook
            </button>
            <button type="button" onClick={() => setEditing(true)}>
              Atualizar conexão
            </button>
            <button type="button" className="is-danger" disabled={saving} onClick={disconnect}>
              Desconectar
            </button>
          </div>
        </div>
      )}

      {(!status.configured || editing) && (
        <form className="meta-connect-form" onSubmit={connect}>
          <div className="meta-form-heading">
            <strong>{status.configured ? 'Atualizar credenciais' : 'Conectar sua conta Meta'}</strong>
            <span>Use um token oficial com acesso ao Dataset e, se usar Lead Ads, à Página.</span>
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
              ID da Página <small>opcional</small>
            </span>
            <input
              inputMode="numeric"
              autoComplete="off"
              placeholder="Para receber Lead Ads"
              value={pageId}
              onChange={(event) => setPageId(event.target.value.replace(/\D/g, ''))}
            />
          </label>
          <label className="meta-token-field">
            <span>Token de acesso da Meta</span>
            <input
              type="password"
              autoComplete="new-password"
              placeholder={status.configured ? 'Informe um novo token para atualizar' : 'Nunca será exibido novamente'}
              value={accessToken}
              onChange={(event) => setAccessToken(event.target.value)}
              required
            />
          </label>
          <div className="meta-form-actions">
            <button type="submit" disabled={saving || !status.serverReady}>
              {saving ? 'Verificando…' : 'Verificar e conectar'}
            </button>
            {editing && (
              <button
                type="button"
                className="secondary"
                disabled={saving}
                onClick={() => {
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
            O token é enviado diretamente ao servidor, criptografado e nunca retorna ao navegador.
          </p>
        </form>
      )}

      {feedback && (
        <p className="meta-feedback" role="status">
          {feedback}
        </p>
      )}
    </section>
  );
}
