import { FinanceiroPanel } from './financeiro/FinanceiroPanel';
import { ChatPanel } from './chat/ChatPanel';
import { EQUIPE_IA } from '../config/recursos';
import { Suspense, type ComponentProps, type CSSProperties } from 'react';
import { ATENDENTE_IA } from '../config/recursos';
import { Link, useNavigate } from 'react-router-dom';
import type { AccessSummary, Business } from '../types';
import { formatPlanPrice, PLAN_CATALOG } from '../config/planos';
import { PanelFallback } from './PanelFallback';
import { ModuleTabs } from './ModuleTabs';
import { allowedArea } from '../pages/dashboard/moduleCatalog';
import { CASHBACK_PAUSED } from '../utils/cashback';
import { lazyNamed } from '../utils/lazyNamed';

// Cada módulo é um arquivo à parte, baixado só quando alguém o abre.
const MenuManager = lazyNamed(() => import('./menu/MenuManager'), 'MenuManager');
const KitchenDisplay = lazyNamed(() => import('./kds/KitchenDisplay'), 'KitchenDisplay');
const CouponsPanel = lazyNamed(() => import('./vendas/CouponsPanel'), 'CouponsPanel');
const PromotionsPanel = lazyNamed(() => import('./vendas/PromotionsPanel'), 'PromotionsPanel');
const InvoicesPanel = lazyNamed(() => import('./fiscal/InvoicesPanel'), 'InvoicesPanel');
const RecoveryPanel = lazyNamed(() => import('./vendas/RecoveryPanel'), 'RecoveryPanel');
const CashbackPanel = lazyNamed(() => import('./vendas/CashbackPanel'), 'CashbackPanel');
const HoursPanel = lazyNamed(() => import('./configuracoes/HoursPanel'), 'HoursPanel');
const StorefrontLookPanel = lazyNamed(() => import('./configuracoes/StorefrontLookPanel'), 'StorefrontLookPanel');
const MenuReportPanel = lazyNamed(() => import('./gestao/MenuReportPanel'), 'MenuReportPanel');
const TeamPanel = lazyNamed(() => import('./configuracoes/TeamPanel'), 'TeamPanel');
const PaymentPanel = lazyNamed(() => import('./configuracoes/PaymentPanel'), 'PaymentPanel');
const ScheduledPanel = lazyNamed(() => import('./pedidos/ScheduledPanel'), 'ScheduledPanel');
const CashPanel = lazyNamed(() => import('./pedidos/CashPanel'), 'CashPanel');
const TablesPanel = lazyNamed(() => import('./configuracoes/TablesPanel'), 'TablesPanel');
const PrazoPanel = lazyNamed(() => import('./configuracoes/PrazoPanel'), 'PrazoPanel');
const BenchmarkPanel = lazyNamed(() => import('./relatorios/BenchmarkPanel'), 'BenchmarkPanel');
const ForecastPanel = lazyNamed(() => import('./estoque/ForecastPanel'), 'ForecastPanel');
const MenuEngineeringPanel = lazyNamed(() => import('./estoque/MenuEngineeringPanel'), 'MenuEngineeringPanel');
const CouriersPanel = lazyNamed(() => import('./entregadores/CouriersPanel'), 'CouriersPanel');
const SatisfactionPanel = lazyNamed(() => import('./satisfacao/SatisfactionPanel'), 'SatisfactionPanel');
const CustomersPanel = lazyNamed(() => import('./crm/CustomersPanel'), 'CustomersPanel');
const RelationshipPanel = lazyNamed(() => import('./crm/RelationshipPanel'), 'RelationshipPanel');
const SalesFunnelPanel = lazyNamed(() => import('./crm/SalesFunnelPanel'), 'SalesFunnelPanel');
const CampaignsPanel = lazyNamed(() => import('./crm/CampaignsPanel'), 'CampaignsPanel');
const AutomationsPanel = lazyNamed(() => import('./crm/AutomationsPanel'), 'AutomationsPanel');
const AttendantPanel = lazyNamed(() => import('./ia/AttendantPanel'), 'AttendantPanel');
const StockPanel = lazyNamed(() => import('./gestao/StockPanel'), 'StockPanel');
const StatusNoticesPanel = lazyNamed(() => import('./gestao/StatusNoticesPanel'), 'StatusNoticesPanel');
const AutoRepliesPanel = lazyNamed(() => import('./gestao/AutoRepliesPanel'), 'AutoRepliesPanel');
const ActivityPanel = lazyNamed(() => import('./gestao/ActivityPanel'), 'ActivityPanel');
const IfoodPanel = lazyNamed(() => import('./integracoes/IfoodPanel'), 'IfoodPanel');
const MetaIntegrationPanel = lazyNamed(() => import('./integracoes/MetaIntegrationPanel'), 'MetaIntegrationPanel');
const SupportPanel = lazyNamed(() => import('./suporte/SupportPanel'), 'SupportPanel');
const PrintQueuePanel = lazyNamed(() => import('./pedidos/PrintQueuePanel'), 'PrintQueuePanel');

export type OperationsModule =
  | 'storefront-look'
  | 'menu-report'
  | 'scheduled'
  | 'cash'
  | 'menu'
  | 'kds'
  | 'invoices'
  | 'advanced'
  | 'payment'
  | 'salon-settings'
  | 'prazo'
  | 'menu-engineering'
  | 'forecast'
  | 'benchmark'
  | 'subscription-club'
  | 'robot'
  | 'coupons'
  | 'promotions'
  | 'recovery'
  | 'cashback'
  | 'hours'
  | 'team'
  | 'couriers'
  | 'satisfaction'
  | 'crm-customers'
  | 'crm-relationship'
  | 'crm-funnel'
  | 'crm-campaigns'
  | 'crm-automations'
  | 'stock'
  | 'status-notices'
  | 'auto-replies'
  | 'activity'
  | 'ifood'
  | 'integrations'
  | 'support'
  | 'print-queue'
  | 'whatsapp-robot'
  | 'customer-messages'
  | 'menu-performance'
  | 'chat'
  | 'financeiro';

type ComingSoonModule = Exclude<
  OperationsModule,
  | 'invoices'
  | 'storefront-look'
  | 'menu-report'
  | 'menu'
  | 'kds'
  | 'coupons'
  | 'promotions'
  | 'recovery'
  | 'cashback'
  | 'hours'
  | 'team'
  | 'payment'
  | 'scheduled'
  | 'cash'
  | 'salon-settings'
  | 'prazo'
  | 'menu-engineering'
  | 'forecast'
  | 'benchmark'
  | 'couriers'
  | 'satisfaction'
  | 'crm-customers'
  | 'crm-relationship'
  | 'crm-funnel'
  | 'crm-campaigns'
  | 'crm-automations'
  | 'robot'
  | 'stock'
  | 'status-notices'
  | 'auto-replies'
  | 'activity'
  | 'ifood'
  | 'integrations'
  | 'support'
  | 'print-queue'
  | 'whatsapp-robot'
  | 'customer-messages'
  | 'menu-performance'
  | 'chat'
  | 'financeiro'
>;

/**
 * Áreas ainda em desenvolvimento. Mostram o que vem e o que usar enquanto isso,
 * sem números de exemplo: o cliente não pode achar que a função já existe.
 */
const COMING_SOON: Record<
  ComingSoonModule,
  { eyebrow: string; title: string; description: string; accent: string; planned: string[]; meanwhile: string }
> = {
  advanced: {
    eyebrow: 'Saúde da operação',
    title: 'Gestão avançada',
    accent: '#fcbe14',
    description: 'Financeiro, estoque e compras no mesmo lugar dos pedidos.',
    planned: [
      'Financeiro: contas a pagar e a receber',
      'Estoque com baixa automática pelos pedidos',
      'Compras e fornecedores'
    ],
    meanwhile: 'faturamento, ticket médio e recompra estão na Visão geral e no Diagnóstico.'
  },
  'subscription-club': {
    eyebrow: 'Receita recorrente',
    title: 'Clube de assinatura',
    accent: '#fcbe14',
    description:
      'Planos mensais da sua loja, como "4 pizzas por mês" ou "marmita de segunda a sexta": o cliente paga todo mês e você sabe quanto vai entrar.',
    planned: [
      'Planos com preço, quantidade de pedidos por mês e itens que entram',
      'Cobrança recorrente no Pix ou no cartão, todo mês',
      'O assinante pede pelo cardápio ou pelo WhatsApp e o sistema desconta do saldo do mês',
      'Pausa e cancelamento pelo próprio cliente, com aviso antes de cada cobrança',
      'Painel com assinantes ativos, receita do mês e quem está para cancelar'
    ],
    meanwhile:
      'o cupom para clientes fiéis e a automação "Segundo pedido" ajudam a criar o hábito de pedir na sua loja.'
  }
};

/** Módulos do plano CRM, com o que cada um faz (para quem ainda não tem o plano). */
const CRM_MODULES: Partial<
  Record<OperationsModule, { title: string; description: string; benefits: string[]; plan?: 'crm_ai' }>
> = {
  'crm-customers': {
    title: 'Clientes',
    description: 'Todos os seus clientes num lugar, com histórico de pedidos, etiquetas e anotações.',
    benefits: [
      'Ficha de cada cliente com o que ele pede e quanto gasta',
      'Etiquetas (VIP, sem cebola…) e anotações da equipe',
      'Busca e filtros por etapa'
    ]
  },
  'crm-relationship': {
    title: 'Relacionamento',
    description: 'Saiba quem está pedindo sempre, quem sumiu e quem precisa de um empurrão.',
    benefits: [
      'Clientes separados sozinhos: primeiro pedido, recorrentes, em risco e inativos',
      'Mensagem pronta no WhatsApp para cada etapa',
      'Quem volta a pedir aparece como recuperado'
    ]
  },
  'crm-funnel': {
    title: 'Funil de vendas',
    description: 'Os contatos que ainda não pediram, do anúncio até o primeiro pedido.',
    benefits: [
      'Leads dos formulários da Meta e das conversas do WhatsApp',
      'Etapas de contato e negociação',
      'O lead que faz pedido vai sozinho para "Ganhou"'
    ]
  },
  'crm-automations': {
    title: 'Automações no WhatsApp',
    description: 'Mensagens que saem sozinhas na hora certa, com cupom pessoal e o resultado medido em reais.',
    benefits: [
      'Carrinho abandonado, cliente sumido, segundo pedido e cashback vencendo',
      'Pede avaliação e avisa o dono na hora quando a nota é ruim',
      'Mostra quantos pedidos e quanto cada automação trouxe'
    ]
  },
  'crm-campaigns': {
    title: 'Campanhas no WhatsApp',
    description: 'Mensagem pronta para um grupo de clientes, como quem está em risco, com cupom e o link do cardápio.',
    benefits: [
      'Segmentos prontos: quem sumiu, segundo pedido e clientes fiéis',
      'Mensagem com o nome de cada cliente, o cupom e o link do cardápio',
      'Mostra quantos voltaram a pedir e quanto gastaram'
    ]
  },
  robot: {
    title: 'Atendente de IA no WhatsApp',
    description: 'Responde na hora as dúvidas dos clientes com as informações da sua loja e manda o link do cardápio.',
    benefits: [
      'Cardápio, preços, horário e entrega respondidos a qualquer hora',
      'Envia o link do cardápio para o cliente pedir',
      'Reclamações e pedidos de atendimento vão para a sua equipe'
    ],
    plan: 'crm_ai'
  },
  'customer-messages': {
    title: 'Mensagens para clientes',
    description: 'Mensagens no WhatsApp que trazem o cliente de volta: automáticas, campanhas e carrinhos abandonados.',
    benefits: [
      'Carrinho abandonado, cliente sumido, segundo pedido e avaliação saindo sozinhos',
      'Campanhas para quem sumiu, para o segundo pedido ou para os fiéis, com cupom',
      'Lista de quem começou o pedido no cardápio e não terminou, com a mensagem pronta'
    ]
  },
  recovery: {
    title: 'Recuperador de vendas',
    description: 'Clientes que começaram o pedido no cardápio digital e não finalizaram.',
    benefits: [
      'Lista dos checkouts abandonados há mais de 20 minutos',
      'Mensagem pronta no WhatsApp, com cupom se você quiser',
      'Mostra quanto foi recuperado'
    ]
  },
  cashback: {
    title: 'Cashback',
    description: 'Parte do valor volta como crédito para o cliente usar no próximo pedido.',
    benefits: [
      'Você escolhe o percentual, o pedido mínimo e a validade',
      'O cliente vê o saldo no cardápio digital',
      'Clientes com saldo e quanto foi usado no mês'
    ]
  }
};

function PlanLockedPanel({
  module,
  onBack,
  embedded = false
}: {
  module: OperationsModule;
  onBack: () => void;
  embedded?: boolean;
}) {
  const content = CRM_MODULES[module]!;
  const crm = PLAN_CATALOG.find((plan) => plan.id === (content.plan ?? 'crm'))!;
  return (
    <section
      className={`operations-module operations-coming-soon plan-locked${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Plano {crm.name}</p>
          <h1>
            {content.title} <em className="coming-soon-tag is-plan">Plano {crm.name}</em>
          </h1>
          <span>{content.description}</span>
        </header>
      )}
      <div className="coming-soon-card">
        <h2>O que você ganha</h2>
        <ul>
          {content.benefits.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          Faz parte do plano <b>{crm.name}</b> ({formatPlanPrice(crm.price)}/mês)
          {content.plan
            ? EQUIPE_IA
              ? ', junto com tudo do CRM e os agentes de IA.'
              : ', junto com tudo do CRM.'
            : ', junto com clientes, funis e recuperador de vendas.'}
        </p>
        <Link className="plan-locked-cta" to="/planos">
          Conhecer o plano {crm.name}
        </Link>
      </div>
    </section>
  );
}

/** Escolhe o módulo e mostra o carregamento enquanto o arquivo dele é baixado. */
export function OperationsModulePanel(props: ComponentProps<typeof OperationsModulePanelContent>) {
  return (
    <Suspense fallback={<PanelFallback />}>
      <OperationsModulePanelContent {...props} />
    </Suspense>
  );
}

function OperationsModulePanelContent({
  module,
  business,
  access,
  onBack,
  profilePhoto
}: {
  module: OperationsModule;
  business: Business;
  access: AccessSummary;
  onBack: () => void;
  /** Foto de perfil da conta: o logo do cardápio digital enquanto a loja não escolher outro. */
  profilePhoto?: string;
}) {
  if (module === 'cashback' && CASHBACK_PAUSED)
    return (
      <section className="operations-module operations-coming-soon">
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Venda mais</p>
          <h1>
            Cashback <em className="coming-soon-tag">Em pausa</em>
          </h1>
          <span>O cashback está pausado: ninguém ganha nem usa crédito por enquanto.</span>
        </header>
      </section>
    );
  if (!allowedArea(access.permissions, module))
    return (
      <section className="operations-module operations-coming-soon">
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Acesso</p>
          <h1>Sem acesso a esta área</h1>
          <span>Seu usuário não tem permissão para abrir esta tela. Se precisar, peça ao dono do estabelecimento.</span>
        </header>
      </section>
    );
  if (CRM_MODULES[module] && !access.features.includes(CRM_MODULES[module]!.plan ? 'ai' : 'crm'))
    return <PlanLockedPanel module={module} onBack={onBack} />;

  if (module === 'menu') {
    return <MenuManager business={business} onBack={onBack} />;
  }

  if (module === 'chat') return <ChatPanel onBack={onBack} />;
  if (module === 'financeiro') return <FinanceiroPanel onBack={onBack} />;

  if (module === 'kds') {
    return <KitchenDisplay business={business} onBack={onBack} />;
  }

  if (module === 'coupons') return <CouponsPanel onBack={onBack} />;
  if (module === 'invoices')
    return <InvoicesPanel onBack={onBack} canConfigure={access.permissions.includes('settings')} />;
  if (module === 'promotions')
    return <PromotionsPanel onBack={onBack} canEdit={access.permissions.includes('marketing')} />;
  if (module === 'recovery') return <RecoveryPanel onBack={onBack} />;
  if (module === 'cashback') return <CashbackPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />;
  if (module === 'hours') return <HoursPanel onBack={onBack} />;
  if (module === 'menu-report') return <MenuReportPanel onBack={onBack} />;
  if (module === 'storefront-look')
    return <StorefrontLookPanel onBack={onBack} businessName={business.name} profilePhoto={profilePhoto} />;
  if (module === 'team') return <TeamPanel onBack={onBack} />;
  if (module === 'payment') return <PaymentPanel onBack={onBack} />;
  if (module === 'salon-settings') return <TablesPanel onBack={onBack} businessName={business.name} />;
  if (module === 'prazo') return <PrazoPanel onBack={onBack} />;
  if (module === 'menu-engineering') return <MenuEngineeringPanel onBack={onBack} />;
  if (module === 'benchmark') return <BenchmarkPanel onBack={onBack} />;
  if (module === 'forecast') return <ForecastPanel onBack={onBack} businessName={business.name} />;
  if (module === 'scheduled')
    return <ScheduledPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />;
  if (module === 'cash') return <CashPanel onBack={onBack} canSeeHistory={access.permissions.includes('reports')} />;
  if (module === 'couriers') return <CouriersPanel onBack={onBack} />;
  if (module === 'satisfaction') return <SatisfactionPanel onBack={onBack} />;
  if (module === 'crm-customers') return <CustomersPanel businessName={business.name} onBack={onBack} />;
  if (module === 'crm-relationship') return <RelationshipPanel businessName={business.name} onBack={onBack} />;
  if (module === 'crm-funnel') return <SalesFunnelPanel onBack={onBack} businessName={business.name} />;
  if (module === 'robot') return <AttendantPanel onBack={onBack} />;
  if (module === 'crm-campaigns') return <CampaignsPanel businessName={business.name} onBack={onBack} />;
  if (module === 'crm-automations') return <AutomationsPanel onBack={onBack} />;
  if (module === 'stock')
    return (
      <StockPanel
        onBack={onBack}
        businessName={business.name}
        canSeeForecast={access.permissions.includes('reports')}
      />
    );
  if (module === 'whatsapp-robot') {
    // O atendente de IA depende do plano com IA e da permissão "agentes de IA".
    const aiTab = !access.features.includes('ai') ? (
      <PlanLockedPanel module="robot" onBack={onBack} embedded />
    ) : !allowedArea(access.permissions, 'robot') ? (
      <p className="store-tool-error">
        Seu usuário não tem acesso ao atendente de IA. Peça ao dono do estabelecimento.
      </p>
    ) : (
      <AttendantPanel onBack={onBack} embedded />
    );
    return (
      <ModuleTabs
        slug="robo-do-whatsapp"
        eyebrow="Atendimento"
        title="Robô do WhatsApp"
        description={`Tudo o que sai sozinho no WhatsApp da loja: as respostas às perguntas dos clientes${ATENDENTE_IA ? ', os avisos de cada etapa do pedido e o atendente de IA' : ' e os avisos de cada etapa do pedido'}.`}
        onBack={onBack}
        tabs={[
          {
            id: 'respostas',
            label: 'Respostas automáticas',
            render: () => <AutoRepliesPanelTab onBack={onBack} />
          },
          { id: 'avisos', label: 'Avisos do pedido', render: () => <StatusNoticesPanel onBack={onBack} embedded /> },
          ...(ATENDENTE_IA ? [{ id: 'ia', label: 'Atendente de IA', render: () => aiTab }] : [])
        ]}
      />
    );
  }
  if (module === 'customer-messages')
    return (
      <ModuleTabs
        slug="mensagens-para-clientes"
        eyebrow="Clientes"
        title="Mensagens para clientes"
        description="Mensagens no WhatsApp que trazem o cliente de volta: as que saem sozinhas, as campanhas que você dispara e os pedidos que ficaram no meio do caminho."
        onBack={onBack}
        tabs={[
          { id: 'automaticas', label: 'Automáticas', render: () => <AutomationsPanel onBack={onBack} embedded /> },
          {
            id: 'campanhas',
            label: 'Campanhas',
            render: () => <CampaignsPanel businessName={business.name} onBack={onBack} embedded />
          },
          { id: 'carrinhos', label: 'Carrinhos abandonados', render: () => <RecoveryPanel onBack={onBack} embedded /> }
        ]}
      />
    );
  if (module === 'menu-performance')
    return (
      <ModuleTabs
        slug="desempenho-do-cardapio"
        eyebrow="Análises"
        title="Desempenho do cardápio"
        description="Quais pratos vendem e dão margem, e quais muita gente abre e pouca gente pede."
        onBack={onBack}
        tabs={[
          { id: 'vendas', label: 'Vendas e margem', render: () => <MenuEngineeringPanel onBack={onBack} embedded /> },
          {
            id: 'visualizacoes',
            label: 'Mais vistos e pouco pedidos',
            render: () => <MenuReportPanel onBack={onBack} embedded />
          }
        ]}
      />
    );
  if (module === 'status-notices') return <StatusNoticesPanel onBack={onBack} />;
  if (module === 'auto-replies') return <AutoRepliesPanel onBack={onBack} />;
  if (module === 'support') return <SupportPanel onBack={onBack} />;
  if (module === 'print-queue') return <PrintQueuePanel onBack={onBack} />;
  if (module === 'activity') return <ActivityPanel onBack={onBack} />;
  if (module === 'ifood') return <IfoodPanel businessId={business.id} onBack={onBack} />;
  if (module === 'integrations') {
    // Os dados da Meta (eventos e leads) são de marketing/clientes; o resto da tela é configuração.
    const canSeeMeta = access.permissions.includes('marketing') || access.permissions.includes('customers');
    return (
      <ModuleTabs
        slug="integracoes"
        eyebrow="Configurações"
        title="Integrações"
        description="Serviços de fora ligados à loja: o Pixel da Meta para medir e melhorar os anúncios, e o iFood com os pedidos no mesmo quadro do PDV."
        onBack={onBack}
        tabs={[
          {
            id: 'meta',
            label: 'Meta (Pixel e Conversions API)',
            render: () =>
              !canSeeMeta ? (
                <p className="store-tool-error">
                  Seu usuário não tem acesso a marketing. Peça ao dono do estabelecimento.
                </p>
              ) : access.features.includes('pixel') ? (
                <div className="integrations-tab">
                  <MetaIntegrationPanel />
                </div>
              ) : (
                <div className="integrations-tab integrations-locked">
                  <p>
                    <strong>O Pixel da Meta não está no seu plano.</strong> Ele já vem no CRM e no CRM AI. No Essencial,
                    é um adicional de R$ 30 por mês, que dá para pagar junto com o plano.
                  </p>
                  <Link to="/planos" className="integrations-locked-link">
                    Ver planos e o Pixel
                  </Link>
                </div>
              )
          },
          {
            id: 'ifood',
            label: 'iFood',
            render: () => <IfoodPanel businessId={business.id} onBack={onBack} embedded />
          }
        ]}
      />
    );
  }

  const content = COMING_SOON[module];
  return (
    <section
      className="operations-module operations-coming-soon"
      style={{ '--module-accent': content.accent } as CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>{content.eyebrow}</p>
        <h1>
          {content.title} <em className="coming-soon-tag">Em breve</em>
        </h1>
        <span>{content.description}</span>
      </header>
      <div className="coming-soon-card">
        <h2>O que vem nesta área</h2>
        <ul>
          {content.planned.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          <b>Enquanto isso:</b> {content.meanwhile}
        </p>
      </div>
    </section>
  );
}

/** Respostas automáticas dentro do Robô do WhatsApp: "Editar os textos dos avisos" abre a aba Avisos. */
function AutoRepliesPanelTab({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  return (
    <AutoRepliesPanel
      onBack={onBack}
      embedded
      onOpenNoticesTab={() =>
        navigate({ pathname: '/dashboard', search: '?tela=robo-do-whatsapp&aba=avisos' }, { replace: true })
      }
    />
  );
}
