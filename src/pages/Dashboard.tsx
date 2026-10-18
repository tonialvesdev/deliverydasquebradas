import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Card, Button, Field, Logo, WindowChrome } from '../components/ui';
import { MoneyInput } from '../components/MoneyInput';
import { CoherenceWarnings, OrdersInsightsPanel } from '../components/OrdersInsights';
import { OrdersImport } from '../components/OrdersImport';
import { WhatsAppPanel } from '../components/WhatsAppPanel';
import { PdvPanel } from '../components/PdvPanel';
import { DeliveryAreasPanel } from '../components/DeliveryAreasPanel';
import { PrinterPanel } from '../components/PrinterPanel';
import { OrderNotificationMonitor } from '../components/OrderNotificationMonitor';
import { OperationsModulePanel, type OperationsModule } from '../components/OperationsModulePanel';
import { MetaIntegrationPanel } from '../components/MetaIntegrationPanel';
import { AnimatedNumber } from '../components/motion';
import { DashboardSkeleton } from '../components/DashboardSkeleton';
import { useAppSession } from '../context/session';
import { api, ApiError } from '../services/api/client';
import type { AgentAccess, AgentId, Business, CoherenceIssue, DashboardData, SalesPeriodSummary, StorefrontSettings } from '../types';
import { CATEGORY_LABELS } from '../agents/diagnostic/config';
import { getScoreClassification } from '../agents/diagnostic/scoring';
import { smoothScrollTo } from '../utils/scroll';
import { loadMenuCatalog, saveMenuCatalog } from '../services/menuCatalog';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(value);
const percentChange = (current: number, previous: number) => previous > 0 ? ((current - previous) / previous) * 100 : null;
const AGENT_CHAT_PROFILES: Partial<Record<AgentId, { welcome: string; suggestions: string[]; pending: string }>> = {
  bia: { welcome: 'Posso transformar suas ofertas em campanhas, legendas e chamadas mais claras.', suggestions: ['Crie uma campanha para o fim de semana', 'Melhore a legenda desta oferta', 'Monte um calendário de conteúdo'], pending: 'A Bia está pronta para trabalhar com marketing, mas ainda precisa de uma API de IA para criar a campanha.' },
  leo: { welcome: 'Posso ajudar a converter conversas em vendas e organizar seus follow-ups.', suggestions: ['Crie uma mensagem de venda', 'Monte um follow-up para orçamento', 'Como responder uma objeção?'], pending: 'O Leo está pronto para atuar em vendas, mas ainda precisa de uma API de IA para elaborar a resposta comercial.' },
  nina: { welcome: 'Posso criar ações de recompra e recuperar clientes que deixaram de pedir.', suggestions: ['Crie uma campanha de recompra', 'Recupere clientes inativos', 'Monte uma régua de fidelização'], pending: 'A Nina está pronta para trabalhar a fidelização, mas ainda precisa de uma API de IA para analisar e responder.' },
  max: { welcome: 'Posso interpretar campanhas, custos e resultados para indicar onde otimizar.', suggestions: ['Analise meu custo por pedido', 'Onde devo reduzir investimento?', 'Compare minhas campanhas'], pending: 'O Max está pronto para analisar o tráfego, mas ainda precisa de uma API de IA conectada aos dados das campanhas.' },
  lia: { welcome: 'Posso desenvolver conceitos de anúncios, roteiros e direções visuais.', suggestions: ['Crie um conceito para anúncio', 'Escreva um roteiro de vídeo curto', 'Sugira três ideias de criativo'], pending: 'A Lia está pronta para desenvolver criativos, mas ainda precisa de uma API de IA para gerar as propostas.' },
  dante: { welcome: 'Posso reunir os resultados da operação e transformar números em prioridades.', suggestions: ['Resuma meus resultados', 'Defina as prioridades da semana', 'Crie um plano de ação'], pending: 'O Dante está pronto para consolidar a estratégia, mas ainda precisa de uma API de IA para produzir a análise.' },
  bruno: { welcome: 'Posso organizar receitas, despesas, margem e rentabilidade do delivery.', suggestions: ['Calcule minha margem', 'Analise minhas despesas', 'Onde estou perdendo dinheiro?'], pending: 'O Bruno está pronto para apoiar o financeiro, mas ainda precisa de uma API de IA conectada aos dados.' }
};
const AGENT_WORKSPACES: Partial<Record<AgentId, { title: string; metrics: { label: string; value: string }[]; panelTitle: string }>> = {
  bia: { title: 'Marketing em foco', metrics: [{ label: 'Campanhas', value: '0' }, { label: 'Alcance', value: '0' }, { label: 'Conversões', value: '0' }], panelTitle: 'Desempenho das campanhas' },
  leo: { title: 'Funil de vendas', metrics: [{ label: 'Leads', value: '0' }, { label: 'Follow-ups', value: '0' }, { label: 'Vendas', value: 'R$ 0' }], panelTitle: 'Conversões por etapa' },
  nina: { title: 'Fidelização', metrics: [{ label: 'Clientes ativos', value: '0' }, { label: 'Recompras', value: '0' }, { label: 'Recuperados', value: '0' }], panelTitle: 'Retenção de clientes' },
  max: { title: 'Tráfego pago', metrics: [{ label: 'Investimento', value: 'R$ 0' }, { label: 'Cliques', value: '0' }, { label: 'CPA', value: 'R$ 0' }], panelTitle: 'Resultados por campanha' },
  lia: { title: 'Produção criativa', metrics: [{ label: 'Conceitos', value: '0' }, { label: 'Roteiros', value: '0' }, { label: 'Anúncios', value: '0' }], panelTitle: 'Produção do período' },
  dante: { title: 'Visão da gestão', metrics: [{ label: 'Receita', value: 'R$ 0' }, { label: 'Pedidos', value: '0' }, { label: 'Prioridades', value: '0' }], panelTitle: 'Resumo da operação' },
  bruno: { title: 'Financeiro', metrics: [{ label: 'Receita', value: 'R$ 0' }, { label: 'Custos', value: 'R$ 0' }, { label: 'Lucro', value: 'R$ 0' }], panelTitle: 'Fluxo financeiro' }
};
const SECTIONS = [
  { id: 'visao-geral', label: 'Visão geral' },
  { id: 'diagnostico', label: 'Diagnóstico' },
  { id: 'pedidos', label: 'Seus pedidos' },
  { id: 'equipe', label: 'Equipe de IA' }
];

type EditValues = {
  averageTicket: number | null;
  monthlyRevenue: number | null;
  monthlyOrders: string;
  monthlyAdsInvestment: number | null;
};

const initialEditValues = (business: Business): EditValues => ({
  averageTicket: business.averageTicket,
  monthlyRevenue: business.monthlyRevenue,
  monthlyOrders: String(business.monthlyOrders ?? ''),
  monthlyAdsInvestment: business.monthlyAdsInvestment
});

function ProfileAvatar({ src, initials, large = false }: { src?: string; initials: string; large?: boolean }) {
  return (
    <span className={`account-avatar${large ? ' large' : ''}`}>
      {src ? <img src={src} alt="" /> : initials}
    </span>
  );
}

function AgentAvatar({ id, large = false }: { id: AgentId; large?: boolean }) {
  return <span className={`agent-face agent-face-${id}${large ? ' large' : ''}`} aria-hidden="true" />;
}

function AgentChat({ agent, onBack }: { agent: AgentAccess; onBack: () => void }) {
  const profile = AGENT_CHAT_PROFILES[agent.id];
  const workspace = AGENT_WORKSPACES[agent.id] || { title: agent.name, metrics: [], panelTitle: 'Visão do período' };
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<{ id: number; role: 'agent' | 'user'; text: string }[]>([
    { id: 1, role: 'agent', text: profile?.welcome || agent.description }
  ]);

  const send = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const id = Date.now();
    setMessages((current) => [...current, { id, role: 'user', text }, { id: id + 1, role: 'agent', text: profile?.pending || 'Este agente ainda precisa de uma API de IA para responder.' }]);
    setDraft('');
  };

  return (
    <section className="agent-chat">
      <header className="agent-chat-header">
        <button type="button" className="agent-chat-back" onClick={onBack}>‹ Equipe de IA</button>
        <div className="agent-chat-identity"><AgentAvatar id={agent.id} large /><div><h1>{agent.name}</h1><p>{agent.description}</p></div></div>
        <span className="agent-api-status"><i /> API não configurada</span>
      </header>
      <div className="agent-chat-body">
        <section className="agent-workspace" aria-label={`Painel de ${agent.name}`}>
          <header>
            <div><strong>{workspace.title}</strong><small>{agent.description}</small></div>
            <span><i /> Atualizado agora</span>
          </header>
          <div className="agent-workspace-metrics">
            {workspace.metrics.map((metric) => <article key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></article>)}
          </div>
          <div className="agent-workspace-chart">
            <strong>{workspace.panelTitle}</strong>
            <div aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
          </div>
        </section>
        <section className="agent-conversation" aria-label={`Conversa com ${agent.name}`}>
          <header>
            <div><AgentAvatar id={agent.id} /><span><strong>Conversa com {agent.name.split(/\s+—\s+/)[0]}</strong><small>Assistente de {agent.name.split(/\s+—\s+/)[1]?.toLowerCase() || 'negócios'}</small></span></div>
            <i aria-label="Aguardando integração" />
          </header>
          <div className="agent-chat-messages" aria-live="polite">
            {messages.map((message) => <article key={message.id} className={message.role}><span>{message.role === 'agent' ? agent.name.split(/\s+—\s+/)[0] : 'Você'}</span><p>{message.text}</p></article>)}
          </div>
          <aside className="agent-chat-context">
            <strong>Experimente perguntar</strong>
            <div>{profile?.suggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => setDraft(suggestion)}>{suggestion}</button>)}</div>
            <p>As respostas reais serão ativadas quando uma API de IA for conectada ao servidor.</p>
          </aside>
        </section>
      </div>
      <form className="agent-chat-composer" onSubmit={send}>
        <span className="agent-composer-icon" aria-hidden="true">⌁</span>
        <textarea value={draft} maxLength={1200} placeholder={`Converse com ${agent.name.split(/\s+—\s+/)[0]}…`} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <button type="submit" disabled={!draft.trim()}>Enviar</button>
      </form>
    </section>
  );
}

function resizeAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      reject(new Error('Escolha uma imagem JPG, PNG ou WebP.'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('A foto deve ter no máximo 5 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      image.onload = () => {
        const size = 320;
        const crop = Math.min(image.naturalWidth, image.naturalHeight);
        const sourceX = (image.naturalWidth - crop) / 2;
        const sourceY = (image.naturalHeight - crop) / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Não foi possível preparar essa imagem.'));
        context.drawImage(image, sourceX, sourceY, crop, crop, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Formulário de atualização: valores controlados, com validação antes de enviar. */
function EditForm({
  business,
  issues,
  saving,
  onCancel,
  onSubmit,
}: {
  business: Business;
  issues: CoherenceIssue[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (payload: Partial<Business>) => void;
}) {
  const [values, setValues] = useState<EditValues>(() => initialEditValues(business));
  const [problem, setProblem] = useState('');
  // Campos que o diagnóstico apontou como incoerentes ficam destacados aqui.
  const marcado = (campo: string) => issues.some((problema) => problema.field === campo);
  const update = (key: keyof EditValues, value: number | null | string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setProblem('');
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const orders = Number(values.monthlyOrders);
    if (values.averageTicket === null || values.averageTicket <= 0) return setProblem('Informe o ticket médio em reais.');
    if (values.monthlyRevenue === null || values.monthlyRevenue <= 0) return setProblem('Informe o faturamento mensal em reais.');
    if (!Number.isFinite(orders) || orders <= 0) return setProblem('Informe quantos pedidos você recebe por mês.');
    if (values.monthlyAdsInvestment === null || values.monthlyAdsInvestment < 0) return setProblem('Informe o investimento em anúncios. Se não investe, deixe 0,00.');

    onSubmit({
      averageTicket: values.averageTicket,
      monthlyRevenue: values.monthlyRevenue,
      monthlyOrders: orders,
      monthlyAdsInvestment: values.monthlyAdsInvestment
    });
  };

  return (
    <Card className="edit">
      <h2>Atualize os dados do delivery</h2>
      {issues.length > 0 && (
        <p className="edit-hint">
          Os campos destacados não fecham com as outras informações. Ajuste e o diagnóstico é recalculado na hora.
        </p>
      )}
      <form onSubmit={submit} noValidate>
        <MoneyInput label="Ticket médio" value={values.averageTicket} onValueChange={(value) => update('averageTicket', value)} fieldInvalid={marcado('averageTicket')} />
        <MoneyInput label="Faturamento mensal" value={values.monthlyRevenue} onValueChange={(value) => update('monthlyRevenue', value)} fieldInvalid={marcado('monthlyRevenue')} />
        <Field
          label="Pedidos por mês"
          type="number"
          min="1"
          inputMode="numeric"
          value={values.monthlyOrders}
          onChange={(event) => update('monthlyOrders', event.target.value)}
        />
        <MoneyInput label="Anúncios mensais" value={values.monthlyAdsInvestment} onValueChange={(value) => update('monthlyAdsInvestment', value)} fieldInvalid={marcado('monthlyAdsInvestment')} />
        <div className="edit-line">
          <Button disabled={saving}>{saving ? 'Salvando...' : 'Salvar e recalcular'}</Button>
          <button type="button" className="edit-cancel" onClick={onCancel}>Cancelar</button>
        </div>
        {problem && <p className="error field-error edit-line" role="alert">{problem}</p>}
      </form>
    </Card>
  );
}

type AccountSection = 'profile' | 'security' | 'billing' | 'integrations';

function AccountSettings({ data, initials, onBack, onAvatarChange, onLocationChange, onIntegrationsChange }: { data: DashboardData; initials: string; onBack: () => void; onAvatarChange: (avatarUrl: string) => Promise<void>; onLocationChange: (location: Pick<Business, 'city' | 'state'>) => Promise<void>; onIntegrationsChange: (channels: Partial<Pick<Business, 'instagram' | 'whatsapp'>>) => Promise<void> }) {
  const [section, setSection] = useState<AccountSection>('profile');
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState('');
  const [locationEditing, setLocationEditing] = useState(false);
  const [locationSaving, setLocationSaving] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState('');
  const [city, setCity] = useState(data.business.city || '');
  const [state, setState] = useState(data.business.state || '');
  const [instagram, setInstagram] = useState(data.business.instagram || '');
  const [whatsapp, setWhatsapp] = useState(data.business.whatsapp || '');
  const [integrationSaving, setIntegrationSaving] = useState<'instagram' | 'whatsapp' | null>(null);
  const [integrationFeedback, setIntegrationFeedback] = useState<Partial<Record<'instagram' | 'whatsapp', string>>>({});
  const planName = data.access.currentPlans.length ? data.access.currentPlans.map((plan) => plan === 'crm_ai' ? 'CRM AI PRO' : 'Gestão de tráfego').join(' + ') : 'Plano gratuito';

  const changeAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarSaving(true);
    setAvatarFeedback('');
    try {
      await onAvatarChange(await resizeAvatar(file));
      setAvatarFeedback('Foto atualizada.');
    } catch (error) {
      setAvatarFeedback(error instanceof Error ? error.message : 'Não foi possível atualizar a foto.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarSaving(true);
    setAvatarFeedback('');
    try {
      await onAvatarChange('');
      setAvatarFeedback('Foto removida.');
    } catch (error) {
      setAvatarFeedback(error instanceof Error ? error.message : 'Não foi possível remover a foto.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const saveLocation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextCity = city.trim();
    const nextState = state.trim().toUpperCase();
    if (!nextCity) return setLocationFeedback('Informe a cidade.');
    if (!/^[A-Z]{2}$/.test(nextState)) return setLocationFeedback('Informe a UF com duas letras.');
    setLocationSaving(true);
    setLocationFeedback('');
    try {
      await onLocationChange({ city: nextCity, state: nextState });
      setCity(nextCity);
      setState(nextState);
      setLocationEditing(false);
      setLocationFeedback('Localização atualizada.');
    } catch (error) {
      setLocationFeedback(error instanceof Error ? error.message : 'Não foi possível atualizar a localização.');
    } finally {
      setLocationSaving(false);
    }
  };

  const cancelLocation = () => {
    setCity(data.business.city || '');
    setState(data.business.state || '');
    setLocationFeedback('');
    setLocationEditing(false);
  };

  const saveIntegration = async (event: React.FormEvent<HTMLFormElement>, channel: 'instagram' | 'whatsapp') => {
    event.preventDefault();
    let value = channel === 'instagram' ? instagram.trim() : whatsapp.trim();

    if (channel === 'instagram' && value) {
      value = value
        .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
        .replace(/^@/, '')
        .replace(/[/?#].*$/, '');
      if (!/^[a-zA-Z0-9._]{1,30}$/.test(value)) {
        setIntegrationFeedback((current) => ({ ...current, instagram: 'Informe um usuário ou link válido do Instagram.' }));
        return;
      }
      value = `@${value}`;
    }

    if (channel === 'whatsapp' && value) {
      const digits = value.replace(/\D/g, '');
      if (!/^\+?[\d\s().-]+$/.test(value) || digits.length < 10 || digits.length > 15) {
        setIntegrationFeedback((current) => ({ ...current, whatsapp: 'Informe um número válido com DDD.' }));
        return;
      }
    }

    setIntegrationSaving(channel);
    setIntegrationFeedback((current) => ({ ...current, [channel]: '' }));
    try {
      await onIntegrationsChange({ [channel]: value });
      if (channel === 'instagram') setInstagram(value);
      else setWhatsapp(value);
      setIntegrationFeedback((current) => ({ ...current, [channel]: channel === 'instagram' ? 'Instagram atualizado.' : 'WhatsApp atualizado.' }));
    } catch (error) {
      setIntegrationFeedback((current) => ({ ...current, [channel]: error instanceof Error ? error.message : 'Não foi possível salvar.' }));
    } finally {
      setIntegrationSaving(null);
    }
  };

  return (
    <section className="account-settings">
      <div className="account-settings-nav">
        <button type="button" className="account-back" onClick={onBack}>‹ Voltar ao painel</button>
        <div><h1>Conta</h1><p>Gerencie sua conta e seu delivery.</p></div>
        <nav aria-label="Configurações da conta">
          <button type="button" className={section === 'profile' ? 'active' : ''} onClick={() => setSection('profile')}><span>●</span> Perfil</button>
          <button type="button" className={section === 'security' ? 'active' : ''} onClick={() => setSection('security')}><span>◆</span> Segurança</button>
          <button type="button" className={section === 'billing' ? 'active' : ''} onClick={() => setSection('billing')}><span>▰</span> Plano e cobrança</button>
          <button type="button" className={section === 'integrations' ? 'active' : ''} onClick={() => setSection('integrations')}><span>‹›</span> Integrações</button>
        </nav>
      </div>

      <div className="account-settings-content">
        {section === 'profile' && (
          <div className="settings-page">
            <header><h2>Detalhes do perfil</h2><p>Informações da sua conta e do estabelecimento.</p></header>
            <div className="settings-row profile-row">
              <span>Perfil</span>
              <div className="settings-value"><ProfileAvatar src={data.user.avatarUrl} initials={initials} large /><div><strong>{data.user.name}</strong><small>{avatarFeedback || data.business.name}</small></div></div>
              <div className="profile-photo-actions">
                <label className={`settings-photo-button${avatarSaving ? ' is-disabled' : ''}`}>
                  {avatarSaving ? 'Salvando…' : 'Alterar foto'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={avatarSaving} onChange={changeAvatar} />
                </label>
                {data.user.avatarUrl && <button type="button" disabled={avatarSaving} onClick={removeAvatar}>Remover</button>}
              </div>
            </div>
            <div className="settings-row"><span>Endereço de e-mail</span><div className="settings-value"><strong>{data.user.email}</strong><small>Usado para entrar no MaisPedido</small></div><span className="settings-badge verified">Verificado</span></div>
            <div className={`settings-row location-row${locationEditing ? ' is-editing' : ''}`}>
              <span>Localização</span>
              {locationEditing ? (
                <form className="location-editor" onSubmit={saveLocation}>
                  <label><span>Cidade</span><input value={city} maxLength={80} autoFocus onChange={(event) => { setCity(event.target.value); setLocationFeedback(''); }} /></label>
                  <label className="location-state"><span>UF</span><input value={state} maxLength={2} onChange={(event) => { setState(event.target.value.toUpperCase()); setLocationFeedback(''); }} /></label>
                  <div className="location-actions"><button type="submit" disabled={locationSaving}>{locationSaving ? 'Salvando…' : 'Salvar'}</button><button type="button" disabled={locationSaving} onClick={cancelLocation}>Cancelar</button></div>
                  {locationFeedback && <small className="location-feedback" role="alert">{locationFeedback}</small>}
                </form>
              ) : (
                <>
                  <div className="settings-value"><strong>{data.business.city || 'Não informada'}{data.business.state ? `, ${data.business.state}` : ''}</strong><small>{locationFeedback || data.business.segment || 'Segmento não informado'}</small></div>
                  <button type="button" onClick={() => { setLocationFeedback(''); setLocationEditing(true); }}>Atualizar</button>
                </>
              )}
            </div>
            <div className="settings-row"><span>Canais conectados</span><div className="settings-value"><strong>{data.business.mainSalesChannel || 'Nenhum canal principal'}</strong><small>{data.business.secondarySalesChannels.length ? data.business.secondarySalesChannels.join(', ') : 'Sem canais secundários'}</small></div><span className="settings-badge">Delivery</span></div>
          </div>
        )}
        {section === 'security' && (
          <div className="settings-page">
            <header><h2>Segurança</h2><p>Controle como sua conta acessa o sistema.</p></header>
            <div className="settings-row"><span>Sessão atual</span><div className="settings-value"><strong>Aplicativo MaisPedido</strong><small>Sessão protegida por token autenticado</small></div><span className="settings-badge verified">Ativa</span></div>
            <div className="settings-row"><span>Senha</span><div className="settings-value"><strong>••••••••••••</strong><small>A senha não é exibida pelo sistema</small></div><span className="settings-badge">Protegida</span></div>
          </div>
        )}
        {section === 'billing' && (
          <div className="settings-page">
            <header><h2>Plano e cobrança</h2><p>Confira os recursos liberados para sua conta.</p></header>
            <div className="settings-row"><span>Plano atual</span><div className="settings-value"><strong>{planName}</strong><small>CRM AI PRO: {data.access.crmAiStatus === 'active' ? 'ativo' : 'não contratado'} · Tráfego: {data.access.trafficStatus === 'active' ? 'ativo' : 'não contratado'}</small></div><Link className="settings-link" to="/planos">Ver planos</Link></div>
            <div className="settings-row"><span>Ciclo atual</span><div className="settings-value"><strong>{new Date(data.access.periodStart).toLocaleDateString('pt-BR')} – {new Date(data.access.periodEnd).toLocaleDateString('pt-BR')}</strong><small>Período de utilização dos agentes</small></div><span className="settings-badge verified">Em dia</span></div>
          </div>
        )}
        {section === 'integrations' && (
          <div className="settings-page">
            <header><h2>Integrações</h2><p>Canais e fontes de dados ligados ao diagnóstico.</p></header>
            <MetaIntegrationPanel />
            <div className="settings-row"><span>Canal principal</span><div className="settings-value"><strong>{data.business.mainSalesChannel || 'Ainda não conectado'}</strong><small>Origem principal dos pedidos</small></div><span className="settings-badge verified">Configurado</span></div>
            <form className="settings-row integration-channel-row" onSubmit={(event) => saveIntegration(event, 'instagram')}>
              <span>Instagram</span>
              <label className="integration-channel-field"><span>Usuário ou link do perfil</span><input value={instagram} maxLength={160} autoComplete="url" placeholder="@seuperfil" onChange={(event) => { setInstagram(event.target.value); setIntegrationFeedback((current) => ({ ...current, instagram: '' })); }} /></label>
              <button type="submit" disabled={integrationSaving !== null}>{integrationSaving === 'instagram' ? 'Salvando…' : 'Salvar'}</button>
              {integrationFeedback.instagram && <small className="integration-channel-feedback" role="status">{integrationFeedback.instagram}</small>}
            </form>
            <form className="settings-row integration-channel-row" onSubmit={(event) => saveIntegration(event, 'whatsapp')}>
              <span>WhatsApp</span>
              <label className="integration-channel-field"><span>Número com DDD</span><input value={whatsapp} maxLength={24} inputMode="tel" autoComplete="tel" placeholder="(11) 99999-9999" onChange={(event) => { setWhatsapp(event.target.value); setIntegrationFeedback((current) => ({ ...current, whatsapp: '' })); }} /></label>
              <button type="submit" disabled={integrationSaving !== null}>{integrationSaving === 'whatsapp' ? 'Salvando…' : 'Salvar'}</button>
              {integrationFeedback.whatsapp && <small className="integration-channel-feedback" role="status">{integrationFeedback.whatsapp}</small>}
            </form>
          </div>
        )}
      </div>
    </section>
  );
}

export function Dashboard() {
  const { user, signOut } = useAppSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeSection, setActiveSection] = useState(SECTIONS[0].id);
  const [navOpen, setNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountView, setAccountView] = useState(false);
  const [whatsappView, setWhatsAppView] = useState(false);
  const [pdvView, setPdvView] = useState(false);
  const [deliveryAreasView, setDeliveryAreasView] = useState(false);
  const [printerView, setPrinterView] = useState(false);
  const [operationsModule, setOperationsModule] = useState<OperationsModule | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | null>(null);
  const [aiTeamOpen, setAiTeamOpen] = useState(false);
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [salesPeriod, setSalesPeriod] = useState<SalesPeriodSummary | null>(null);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [periodError, setPeriodError] = useState('');
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const [storefrontPreviewOpen, setStorefrontPreviewOpen] = useState(false);
  const [storefrontPreviewKey, setStorefrontPreviewKey] = useState(0);
  const [localNetworks, setLocalNetworks] = useState<{ name: string; address: string; origin: string }[]>([]);
  const [selectedLocalOrigin, setSelectedLocalOrigin] = useState('');
  const [localNetworkLoading, setLocalNetworkLoading] = useState(false);
  const [localNetworkError, setLocalNetworkError] = useState('');
  const [localQrCode, setLocalQrCode] = useState('');
  const [localLinkCopied, setLocalLinkCopied] = useState(false);
  // Só anima as barras depois que o negócio apareceu: a largura sai de 0 para o valor real.
  const [barsReady, setBarsReady] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    api
      .dashboard()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) return; // o guard redireciona
        setError(err instanceof Error ? err.message : 'Não foi possível carregar o diagnóstico.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  // Mensagem de confirmação vinda do processamento do diagnóstico.
  useEffect(() => {
    if (!user || !data) return;
    let active = true;
    api.storefrontAdmin()
      .then(async ({ settings, products }) => {
        if (!active) return;
        setStorefront(settings);

        if (products.length) {
          saveMenuCatalog(data.business.id, products);
          return;
        }

        const published = await api.saveStorefrontCatalog(loadMenuCatalog(data.business.id));
        if (active) saveMenuCatalog(data.business.id, published);
      })
      .catch(() => {
        // O painel continua utilizável mesmo se o link público estiver indisponível.
      });
    return () => {
      active = false;
    };
  }, [data?.business.id, user]);

  useEffect(() => {
    const state = location.state as { notice?: string } | null;
    if (state?.notice) setNotice(state.notice);
  }, [location.state]);

  // O pequeno atraso garante que o navegador pinte o estado inicial antes da transição.
  useEffect(() => {
    if (!data) return;
    const timer = window.setTimeout(() => setBarsReady(true), 80);
    return () => {
      window.clearTimeout(timer);
      setBarsReady(false);
    };
  }, [data]);

  useEffect(() => {
    if (!data || periodFrom || periodTo) return;
    const today = new Date().toISOString().slice(0, 10);
    const initialTo = data.diagnostic.orders?.to || today;
    const initialFrom = data.diagnostic.orders?.from || `${initialTo.slice(0, 8)}01`;
    setPeriodFrom(initialFrom);
    setPeriodTo(initialTo);
    setPeriodLoading(true);
    api.salesPeriod(data.business.id, initialFrom, initialTo)
      .then(setSalesPeriod)
      .catch((err) => setPeriodError(err instanceof Error ? err.message : 'Não foi possível carregar o período.'))
      .finally(() => setPeriodLoading(false));
  }, [data, periodFrom, periodTo]);

  useEffect(() => {
    if (!accountOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [accountOpen]);

  useEffect(() => {
    if (!storefrontPreviewOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStorefrontPreviewOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [storefrontPreviewOpen]);

  useEffect(() => {
    if (!storefrontPreviewOpen || !storefront) return;
    let active = true;
    setLocalNetworkLoading(true);
    setLocalNetworkError('');
    setLocalLinkCopied(false);
    api.localNetwork().then(({ enabled, networks }) => {
      if (!active) return;
      setLocalNetworks(networks);
      setSelectedLocalOrigin(networks[0]?.origin || '');
      if (!enabled) setLocalNetworkError('Ative o modo de teste local para acessar o cardápio pelo celular.');
      else if (!networks.length) setLocalNetworkError('Não encontramos uma rede local ativa neste computador.');
    }).catch((reason) => {
      if (active) setLocalNetworkError(reason instanceof Error ? reason.message : 'Não foi possível preparar o acesso pelo celular.');
    }).finally(() => {
      if (active) setLocalNetworkLoading(false);
    });
    return () => { active = false; };
  }, [storefront, storefrontPreviewOpen]);

  useEffect(() => {
    if (!selectedLocalOrigin || !storefront) {
      setLocalQrCode('');
      return;
    }
    let active = true;
    const localUrl = `${selectedLocalOrigin}/pedido/${storefront.slug}`;
    QRCode.toDataURL(localUrl, { width: 240, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#17203A', light: '#FFFFFFFF' } })
      .then((value) => { if (active) setLocalQrCode(value); })
      .catch(() => { if (active) setLocalNetworkError('Não foi possível gerar o QR Code deste endereço.'); });
    return () => { active = false; };
  }, [selectedLocalOrigin, storefront]);

  const save = async (payload: Partial<Business>) => {
    if (!data) return;
    setError('');
    setSaving(true);
    try {
      const next = await api.updateBusiness(data.business.id, payload);
      setData({ ...data, business: next.business, diagnostic: next.diagnostic });
      setEditing(false);
      setNotice('Dados atualizados e diagnóstico recalculado.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      setError(err instanceof Error ? err.message : 'Erro ao atualizar.');
    } finally {
      setSaving(false);
    }
  };

  const updateAvatar = async (avatarUrl: string) => {
    if (!data) return;
    const profile = await api.updateProfile({ avatarUrl });
    setData((current) => current ? { ...current, user: profile.user } : current);
  };

  const updateLocation = async (location: Pick<Business, 'city' | 'state'>) => {
    if (!data) return;
    const next = await api.updateBusiness(data.business.id, location);
    setData((current) => current ? { ...current, business: next.business, diagnostic: next.diagnostic } : current);
  };

  const updateIntegrations = async (channels: Partial<Pick<Business, 'instagram' | 'whatsapp'>>) => {
    if (!data) return;
    const next = await api.updateBusiness(data.business.id, channels);
    setData((current) => current ? { ...current, business: next.business, diagnostic: next.diagnostic } : current);
  };

  const toggleEditing = () => {
    setError('');
    setEditing((current) => !current);
  };

  const editFromAccount = () => {
    setAccountOpen(false);
    setNavOpen(false);
    setAccountView(true);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setSelectedAgentId(null);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const leaveAccount = () => {
    signOut();
    navigate('/login', { replace: true });
  };

  const importOrders = async (csv: string) => {
    if (!data) throw new Error('O painel ainda não foi carregado.');
    const result = await api.importOrders(data.business.id, csv);
    setData({ ...data, diagnostic: result.diagnostic });
    setNotice(`${result.imported} pedido${result.imported === 1 ? '' : 's'} importado${result.imported === 1 ? '' : 's'} e diagnóstico recalculado.`);
    return result;
  };

  const goToSection = (id: string) => {
    setAccountView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setActiveSection(id);
    setNavOpen(false);
    smoothScrollTo(id);
  };

  const openOperationalView = (view: 'whatsapp' | 'pdv' | 'delivery' | 'printer') => {
    setWhatsAppView(view === 'whatsapp');
    setPdvView(view === 'pdv');
    setDeliveryAreasView(view === 'delivery');
    setPrinterView(view === 'printer');
    setOperationsModule(null);
    setAccountView(false);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const openOperationsModule = (module: OperationsModule) => {
    setOperationsModule(module);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setAccountView(false);
    setSelectedAgentId(null);
    setAiTeamOpen(false);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const openAgent = (agentId: AgentId) => {
    const agent = data?.access.agents.find((item) => item.id === agentId);
    if (!agent?.available) {
      navigate('/planos');
      return;
    }
    setActiveSection('equipe');
    setSelectedAgentId(agentId);
    setAiTeamOpen(true);
    setAccountView(false);
    setWhatsAppView(false);
    setPdvView(false);
    setDeliveryAreasView(false);
    setPrinterView(false);
    setOperationsModule(null);
    setNavOpen(false);
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  const applySalesPeriod = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!data) return;
    if (!periodFrom || !periodTo) return setPeriodError('Escolha a data inicial e a data final.');
    if (periodFrom > periodTo) return setPeriodError('A data inicial deve ser anterior à data final.');
    setPeriodLoading(true);
    setPeriodError('');
    try {
      setSalesPeriod(await api.salesPeriod(data.business.id, periodFrom, periodTo));
    } catch (err) {
      setPeriodError(err instanceof Error ? err.message : 'Não foi possível carregar o período.');
    } finally {
      setPeriodLoading(false);
    }
  };

  if (loading) return <DashboardSkeleton />;

  // Falha real de carregamento: nunca deixar o usuário preso sem ação possível.
  if (!data) {
    return (
      <main className="loader">
        <div className="loader-box">
          <h1>Não conseguimos carregar seu diagnóstico</h1>
          <p>{error || 'Tente novamente em instantes.'}</p>
          <div className="loader-actions">
            <Button onClick={() => window.location.reload()}>Tentar de novo</Button>
            <Button
              secondary
              onClick={() => {
                signOut();
                navigate('/login', { replace: true });
              }}
            >
              Entrar novamente
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const { business, diagnostic, access } = data;
  const initials = data.user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const plansLabel = access.currentPlans.length === 0 ? 'Plano gratuito' : access.currentPlans.map((plan) => plan === 'crm_ai' ? 'CRM AI PRO' : 'Gestão de tráfego').join(' + ');
  const metrics: [string, string, number | null][] = [
    ['Faturamento', salesPeriod ? money(salesPeriod.current.revenue) : money(business.monthlyRevenue), salesPeriod ? percentChange(salesPeriod.current.revenue, salesPeriod.previous.revenue) : null],
    ['Pedidos', salesPeriod ? String(salesPeriod.current.orders) : `${business.monthlyOrders}/mês`, salesPeriod ? percentChange(salesPeriod.current.orders, salesPeriod.previous.orders) : null],
    ['Ticket médio', salesPeriod ? money(salesPeriod.current.averageTicket) : money(business.averageTicket), salesPeriod ? percentChange(salesPeriod.current.averageTicket, salesPeriod.previous.averageTicket) : null],
    ['Anúncios', money(business.monthlyAdsInvestment), null],
    ['Meta', business.goal, null]
  ];
  const selectedAgent = selectedAgentId ? access.agents.find((agent) => agent.id === selectedAgentId) : undefined;
  const storefrontUrl = storefront
    ? `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${storefront.slug}`
    : '';
  // A prévia usa a origem atual para continuar funcionando dentro do aplicativo
  // desktop. O link público acima continua sendo o endereço compartilhável.
  const storefrontPreviewUrl = storefront
    ? `${window.location.origin}/pedido/${storefront.slug}`
    : '';
  const localStorefrontUrl = storefront && selectedLocalOrigin
    ? `${selectedLocalOrigin}/pedido/${storefront.slug}`
    : '';

  return (
    <div className="system-desktop">
      <OrderNotificationMonitor businessId={business.id} onOpenOrders={() => openOperationalView('pdv')} />
      <div className="system-window">
        <WindowChrome title="MaisPedido" context={business.name} />
    <div className={`app-shell ${navOpen ? 'nav-open' : ''} ${accountView ? 'account-mode' : ''}`}>
      <button
        type="button"
        className={`nav-backdrop ${navOpen ? 'is-visible' : ''}`}
        aria-label="Fechar menu"
        tabIndex={navOpen ? 0 : -1}
        onClick={() => setNavOpen(false)}
      />
      {!accountView && (
      <aside id="dashboard-nav">
        <Logo />
        <nav>
          {SECTIONS.filter((section) => section.id !== 'pedidos' || diagnostic.orders).map((section) => section.id === 'equipe' ? (
            <button
              type="button"
              key={section.id}
              className={`ai-team-toggle ${aiTeamOpen ? 'active' : ''}`}
              aria-expanded={aiTeamOpen}
              aria-controls="sidebar-ai-agents"
              onClick={() => { setAiTeamOpen((current) => !current); setNavOpen(false); }}
            >
              <span>{section.label}</span><i aria-hidden="true" />
            </button>
          ) : (
            <a
              key={section.id}
            className={!accountView && !whatsappView && !pdvView && !deliveryAreasView && !printerView && !operationsModule && activeSection === section.id ? 'active' : ''}
              href={`#${section.id}`}
              onClick={(event) => {
                event.preventDefault();
                goToSection(section.id);
              }}
            >
              {section.label}
            </a>
          ))}
          <div className="sidebar-operations" aria-label="Central de operações">
            <span className="operation-group-title">Seu dia a dia</span>
            <button type="button" className={`sidebar-operation-item whatsapp-nav ${whatsappView ? 'active' : ''}`} onClick={() => openOperationalView('whatsapp')}><span className="operation-icon" aria-hidden="true">◉</span><span className="operation-label">WhatsApp</span></button>
            <button type="button" className={`sidebar-operation-item pdv-nav ${pdvView ? 'active' : ''}`} onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true">▦</span><span className="operation-label">Pedidos balcão (PDV)</span></button>
            <button type="button" className="operation-credit" onClick={() => navigate('/planos')}><span aria-hidden="true">✦</span><span><strong>Mais crédito para você</strong><small>Confira agora</small></span></button>
            <button type="button" className="sidebar-operation-item salon-orders-nav" onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true">⌑</span><span className="operation-label">Pedidos salão</span></button>
            <button type="button" className={`sidebar-operation-item scheduled-nav ${operationsModule === 'scheduled' ? 'active' : ''}`} onClick={() => openOperationsModule('scheduled')}><span className="operation-icon" aria-hidden="true">□</span><span className="operation-label">Pedidos agendados</span><span className="operation-meta">4</span></button>
            <button type="button" className={`sidebar-operation-item menu-manager-nav ${operationsModule === 'menu' ? 'active' : ''}`} onClick={() => openOperationsModule('menu')}><span className="operation-icon" aria-hidden="true">≡</span><span className="operation-label">Gestor de cardápio</span><span className="operation-chevron" aria-hidden="true">›</span></button>
            <button type="button" className={`sidebar-operation-item delivery-areas-nav ${deliveryAreasView ? 'active' : ''}`} onClick={() => openOperationalView('delivery')}><span className="operation-icon" aria-hidden="true">⌖</span><span className="operation-label">Entregas</span><span className="operation-chevron" aria-hidden="true">›</span></button>
            <button type="button" className="sidebar-operation-item performance-nav" onClick={() => goToSection('diagnostico')}><span className="operation-icon" aria-hidden="true">↗</span><span className="operation-label">Meu desempenho</span></button>
            <button type="button" className={`sidebar-operation-item kitchen-nav ${operationsModule === 'kds' ? 'active' : ''}`} onClick={() => openOperationsModule('kds')}><span className="operation-icon" aria-hidden="true">≋</span><span className="operation-label">Cozinha · KDS</span></button>
            <button type="button" className={`sidebar-operation-item invoice-nav ${operationsModule === 'invoices' ? 'active' : ''}`} onClick={() => openOperationsModule('invoices')}><span className="operation-icon" aria-hidden="true">▤</span><span className="operation-label">Notas fiscais</span><span className="operation-tag is-new">Novo</span></button>
            <button type="button" className={`sidebar-operation-item management-nav ${operationsModule === 'advanced' ? 'active' : ''}`} onClick={() => openOperationsModule('advanced')}><span className="operation-icon" aria-hidden="true">◎</span><span className="operation-label">Gestão avançada</span><span className="operation-chevron" aria-hidden="true">›</span></button>
            <button type="button" className={`sidebar-operation-item payment-nav ${operationsModule === 'payment' ? 'active' : ''}`} onClick={() => openOperationsModule('payment')}><span className="operation-icon" aria-hidden="true">$</span><span className="operation-label">Pagamento online</span></button>
            <button type="button" className={`sidebar-operation-item robot-nav ${operationsModule === 'robot' ? 'active' : ''}`} onClick={() => openOperationsModule('robot')}><span className="operation-icon" aria-hidden="true">◇</span><span className="operation-label">Robô</span><span className="operation-chevron" aria-hidden="true">›</span></button>

            <span className="operation-group-title operation-group-divider">Meu salão</span>
            <button type="button" className="sidebar-operation-item salon-nav" onClick={() => openOperationalView('pdv')}><span className="operation-icon" aria-hidden="true">⌘</span><span className="operation-label">Gestão de salão</span><span className="operation-tag is-free">Grátis</span></button>
            <button type="button" className={`sidebar-operation-item salon-settings-nav ${operationsModule === 'salon-settings' ? 'active' : ''}`} onClick={() => openOperationsModule('salon-settings')}><span className="operation-icon" aria-hidden="true">⚙</span><span className="operation-label">Configurações salão</span><span className="operation-chevron" aria-hidden="true">›</span></button>

            <span className="operation-group-title operation-group-divider">Configurações</span>
            <button type="button" className={`sidebar-operation-item delivery-areas-nav ${deliveryAreasView ? 'active' : ''}`} onClick={() => openOperationalView('delivery')}><span className="operation-icon" aria-hidden="true">⌖</span><span className="operation-label">Áreas de entrega</span></button>
            <button type="button" className={`sidebar-operation-item printer-nav ${printerView ? 'active' : ''}`} onClick={() => openOperationalView('printer')}><span className="operation-icon" aria-hidden="true">▤</span><span className="operation-label">Impressora</span></button>
          </div>
        </nav>
        <section id="sidebar-ai-agents" className={`sidebar-ai-team ${aiTeamOpen ? 'is-open' : ''}`} aria-label="Equipe de inteligência artificial" aria-hidden={!aiTeamOpen}>
          <div className="sidebar-ai-team-inner">
            <span className="sidebar-ai-title">Suas IAs</span>
            <div>
            {access.agents.filter((agent) => agent.id !== 'delivery_diagnostic').map((agent) => {
              const [name, role = 'Assistente'] = agent.name.split(/\s+—\s+/);
              return (
                <button type="button" tabIndex={aiTeamOpen ? 0 : -1} className={`${agent.available ? '' : 'is-locked'}${selectedAgentId === agent.id ? ' is-selected' : ''}`} key={agent.id} onClick={() => openAgent(agent.id)} title={agent.description}>
                  <AgentAvatar id={agent.id} />
                  <span><strong>{name}</strong><small>{role}</small></span>
                  <i className={agent.available ? 'is-online' : ''} aria-label={agent.available ? 'Disponível' : 'Indisponível'} />
                </button>
              );
            })}
            </div>
          </div>
        </section>
        <div className={`account-menu ${accountOpen ? 'is-open' : ''}`}>
          {accountOpen && (
            <div className="account-popover" role="dialog" aria-label="Opções da conta">
              <header>
                <ProfileAvatar src={data.user.avatarUrl} initials={initials} large />
                <div><strong>{data.user.name}</strong><small>{data.user.email}</small></div>
              </header>
              <div className="account-actions">
                <button type="button" onClick={editFromAccount}><span aria-hidden="true">⚙</span> Editar delivery</button>
                <button type="button" onClick={leaveAccount}><span aria-hidden="true">↪</span> Sair</button>
              </div>
              <button type="button" className="account-switch" onClick={leaveAccount}><span aria-hidden="true">＋</span> Entrar com outra conta</button>
            </div>
          )}
          <button
            type="button"
            className="account-trigger"
            aria-expanded={accountOpen}
            aria-haspopup="dialog"
            onClick={() => setAccountOpen((current) => !current)}
          >
            <ProfileAvatar src={data.user.avatarUrl} initials={initials} />
            <span className="account-identity"><strong>{data.user.name}</strong><small>{data.user.email}</small></span>
            <span className="account-chevron" aria-hidden="true">⌃</span>
          </button>
        </div>
      </aside>
      )}
      <main className={`dashboard ${accountView ? 'account-dashboard' : ''} ${whatsappView ? 'whatsapp-dashboard' : ''} ${pdvView ? 'pdv-dashboard' : ''} ${deliveryAreasView ? 'delivery-areas-dashboard' : ''} ${printerView ? 'printer-dashboard' : ''} ${operationsModule ? 'operations-module-dashboard' : ''} ${selectedAgent ? 'agent-dashboard' : ''}`}>
        {accountView ? (
          <AccountSettings data={data} initials={initials} onBack={() => setAccountView(false)} onAvatarChange={updateAvatar} onLocationChange={updateLocation} onIntegrationsChange={updateIntegrations} />
        ) : whatsappView ? (
          <WhatsAppPanel />
        ) : pdvView ? (
          <PdvPanel businessId={business.id} businessName={business.name} />
        ) : deliveryAreasView ? (
          <DeliveryAreasPanel businessId={business.id} location={[business.city, business.state].filter(Boolean).join(' · ')} />
        ) : printerView ? (
          <PrinterPanel businessId={business.id} businessName={business.name} phone={business.whatsapp} />
        ) : operationsModule ? (
          <OperationsModulePanel module={operationsModule} business={business} totalOrders={diagnostic.orders?.totalOrders ?? business.monthlyOrders ?? 0} onBack={() => { setOperationsModule(null); setActiveSection('visao-geral'); window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0); }} />
        ) : selectedAgent ? (
          <AgentChat key={selectedAgent.id} agent={selectedAgent} onBack={() => { setSelectedAgentId(null); setActiveSection('visao-geral'); window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0); }} />
        ) : (
        <>
        <header>
          <div>
            <p className="eyebrow">{business.name.toUpperCase()}</p>
            <h1>Olá, {data.user.name.split(' ')[0]} <span aria-hidden="true">👋</span></h1>
            <p>Veja onde seu delivery pode ganhar mais força.</p>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className="nav-toggle"
              aria-expanded={navOpen}
              aria-controls="dashboard-nav"
              onClick={() => setNavOpen((current) => !current)}
            >
              <span aria-hidden="true">☰</span> Menu
            </button>
            {storefrontUrl && (
              <>
                <button type="button" className="button secondary dashboard-storefront-test" onClick={() => setStorefrontPreviewOpen(true)}>
                  <span aria-hidden="true">▯</span> Teste no celular
                </button>
                <a className="button dashboard-storefront-button" href={storefrontUrl} target="_blank" rel="noreferrer">
                  <span aria-hidden="true">↗</span> Abrir cardápio digital
                </a>
              </>
            )}
            <Button secondary onClick={toggleEditing}>{editing ? 'Cancelar' : 'Atualizar dados'}</Button>
          </div>
        </header>
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <section className="access-overview card"><div><p className="eyebrow">SEU PLANO</p><h2>{plansLabel}</h2><span>Tráfego: {access.trafficStatus === 'active' ? 'ativo' : access.trafficStatus === 'none' ? 'não contratado' : access.trafficStatus} · CRM AI PRO: {access.crmAiStatus === 'active' ? 'ativo' : access.crmAiStatus === 'none' ? 'não contratado' : access.crmAiStatus}</span></div><Link className="button secondary" to="/planos">Ver planos e acessos</Link></section>
        {editing && <EditForm business={business} issues={diagnostic.issues} saving={saving} onCancel={toggleEditing} onSubmit={save} />}
        <CoherenceWarnings issues={diagnostic.issues} />
        <OrdersImport onImport={importOrders} />
        <section id="visao-geral" className="overview">
          <Card className="score-card">
            <p>DELIVERY SCORE</p>
            <strong>
              <AnimatedNumber value={diagnostic.score} />
              <small>/100</small>
            </strong>
            <b>{getScoreClassification(diagnostic.score)}</b>
            <div className="score-line">
              <i className={barsReady ? 'is-filled' : ''} style={{ width: `${diagnostic.score}%` }} />
            </div>
          </Card>
          <div className="metric-grid">
            <form className="sales-period" onSubmit={applySalesPeriod}>
              <div className="sales-period-title"><span aria-hidden="true">▦</span><div><strong>Período das vendas</strong><small>Compare com o período anterior equivalente.</small></div></div>
              <label><span>Início</span><input type="date" value={periodFrom} max={periodTo || undefined} onChange={(event) => { setPeriodFrom(event.target.value); setPeriodError(''); }} /></label>
              <label><span>Final</span><input type="date" value={periodTo} min={periodFrom || undefined} onChange={(event) => { setPeriodTo(event.target.value); setPeriodError(''); }} /></label>
              <button type="submit" disabled={periodLoading}>{periodLoading ? 'Carregando…' : 'Aplicar período'}</button>
              {periodError && <small className="sales-period-error" role="alert">{periodError}</small>}
            </form>
            {metrics.map(([label, value, comparison], index) => (
              <Card key={label} className={index < 3 ? 'sales-metric' : ''}>
                <p>{label}</p><strong>{value}</strong>
                {salesPeriod && index < 3 && (
                  <small className={`metric-comparison ${comparison === null ? 'neutral' : comparison >= 0 ? 'positive' : 'negative'}`}>
                    {comparison === null ? 'Sem base no período anterior' : `${comparison >= 0 ? '+' : '−'}${Math.abs(comparison).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% vs. período anterior`}
                  </small>
                )}
              </Card>
            ))}
          </div>
        </section>
        <section id="diagnostico" className="diagnostic">
          <div>
            <p className="eyebrow">DIAGNÓSTICO DO DELIVERY</p>
            <h2>Onde vale colocar energia agora.</h2>
            <Card className="problem">
              <span>SEU PRINCIPAL GARGALO</span>
              <h3>{CATEGORY_LABELS[diagnostic.mainProblem]}</h3>
              <p>{diagnostic.mainProblem === 'loyalty' ? 'Seu delivery poderia aproveitar melhor quem já comprou. Uma estratégia de recompra aumenta faturamento sem depender apenas de novos clientes.' : 'Este é o ponto que hoje tem maior potencial para destravar resultados consistentes no seu delivery.'}</p>
            </Card>
          </div>
          <Card className="categories">
            <h3>Notas por área</h3>
            {Object.entries(diagnostic.categories).map(([key, value]) => (
              <div className="bar" key={key}>
                <span>{CATEGORY_LABELS[key as keyof typeof CATEGORY_LABELS]}</span>
                <i><b className={barsReady ? 'is-filled' : ''} style={{ '--bar-width': `${value}%` } as React.CSSProperties} /></i>
                <strong>{value}</strong>
              </div>
            ))}
          </Card>
        </section>
        {diagnostic.orders && <OrdersInsightsPanel orders={diagnostic.orders} />}
        <section className="recommendations">
          <p className="eyebrow">PRÓXIMOS PASSOS</p>
          <h2>Recomendações para o seu momento.</h2>
          <div className="three">
            {diagnostic.recommendations.map((item, index) => (
              <Card key={item.title}><i>0{index + 1}</i><h3>{item.title}</h3><p>{item.description}</p></Card>
            ))}
          </div>
          <Link to="/planos" className="button">Quero melhorar meu delivery</Link>
        </section>
        </>
        )}
      </main>
    </div>
      </div>
      {storefrontPreviewOpen && storefrontPreviewUrl && createPortal(
        <div className="storefront-preview-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setStorefrontPreviewOpen(false); }}>
          <section className="storefront-preview-dialog" role="dialog" aria-modal="true" aria-labelledby="storefront-preview-title">
            <header>
              <div><strong id="storefront-preview-title">Simulador do celular</strong><span>Use o mouse para navegar, adicionar itens e testar o pedido.</span></div>
              <div>
                <button type="button" className="storefront-preview-reload" onClick={() => setStorefrontPreviewKey((current) => current + 1)}>Recarregar</button>
                <a href={storefrontUrl} target="_blank" rel="noreferrer">Abrir link público</a>
                <button type="button" aria-label="Fechar simulador" onClick={() => setStorefrontPreviewOpen(false)}>×</button>
              </div>
            </header>
            <div className="storefront-phone-stage">
              <div className="storefront-phone-preview">
                <div className="storefront-phone-frame">
                  <span className="storefront-phone-speaker" aria-hidden="true" />
                  <iframe key={storefrontPreviewKey} src={storefrontPreviewUrl} title="Simulador interativo do cardápio digital no celular" />
                </div>
                <p><i aria-hidden="true" /> Prévia interativa em tela de celular</p>
              </div>
              <aside className="storefront-lan-test" aria-label="Testar no celular real">
                <header><span aria-hidden="true">⌁</span><div><strong>Testar no celular real</strong><small>Disponível enquanto este aplicativo estiver aberto</small></div></header>
                {localNetworkLoading && <div className="storefront-lan-loading"><i /> Preparando acesso local…</div>}
                {!localNetworkLoading && localNetworkError && <div className="storefront-lan-error"><strong>Acesso local indisponível</strong><span>{localNetworkError}</span></div>}
                {!localNetworkLoading && localStorefrontUrl && <>
                  <div className="storefront-qr-shell">{localQrCode ? <img src={localQrCode} alt="QR Code para abrir o cardápio no celular" /> : <span>Gerando QR Code…</span>}</div>
                  <strong className="storefront-lan-address">{localStorefrontUrl}</strong>
                  {localNetworks.length > 1 && <label className="storefront-network-select"><span>Rede do computador</span><select value={selectedLocalOrigin} onChange={(event) => { setSelectedLocalOrigin(event.target.value); setLocalLinkCopied(false); }}>{localNetworks.map((network) => <option value={network.origin} key={`${network.name}-${network.address}`}>{network.name} · {network.address}</option>)}</select></label>}
                  <button type="button" className="storefront-copy-local" onClick={() => { void navigator.clipboard.writeText(localStorefrontUrl).then(() => setLocalLinkCopied(true)); }}>{localLinkCopied ? 'Endereço copiado' : 'Copiar endereço local'}</button>
                  <ol><li>Conecte o celular ao mesmo Wi‑Fi do computador.</li><li>Leia o QR Code com a câmera do celular.</li><li>Se o Windows perguntar, permita o acesso em redes privadas.</li></ol>
                  <p>Este endereço não funciona fora da sua rede Wi‑Fi.</p>
                </>}
              </aside>
            </div>
          </section>
        </div>
      , document.body)}
    </div>
  );
}
