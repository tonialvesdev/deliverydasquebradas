import { Suspense, type ComponentProps } from 'react';
import type { AccessSummary, Business } from '../types';
import { allowedArea } from '../pages/dashboard/moduleCatalog';
import { lazyNamed } from '../utils/lazyNamed';
import { ChatPanel } from './chat/ChatPanel';
import { PanelFallback } from './PanelFallback';

// Cada módulo é um arquivo à parte, baixado só quando alguém o abre.
const MenuManager = lazyNamed(() => import('./menu/MenuManager'), 'MenuManager');
const KitchenDisplay = lazyNamed(() => import('./kds/KitchenDisplay'), 'KitchenDisplay');
const HoursPanel = lazyNamed(() => import('./configuracoes/HoursPanel'), 'HoursPanel');
const ScheduledPanel = lazyNamed(() => import('./pedidos/ScheduledPanel'), 'ScheduledPanel');
const CouriersPanel = lazyNamed(() => import('./entregadores/CouriersPanel'), 'CouriersPanel');
const IfoodPanel = lazyNamed(() => import('./integracoes/IfoodPanel'), 'IfoodPanel');
const SupportPanel = lazyNamed(() => import('./suporte/SupportPanel'), 'SupportPanel');
const PrintQueuePanel = lazyNamed(() => import('./pedidos/PrintQueuePanel'), 'PrintQueuePanel');
const HistoricoPedidos = lazyNamed(() => import('./historico/HistoricoPedidos'), 'HistoricoPedidos');
const AjustesPanel = lazyNamed(() => import('./ajustes/AjustesPanel'), 'AjustesPanel');

/** Módulos do painel da loja que abrem numa tela própria (o gestor de pedidos, as áreas e a impressora são telas do painel). */
export type OperationsModule =
  | 'menu'
  | 'kds'
  | 'hours'
  | 'scheduled'
  | 'couriers'
  | 'chat'
  | 'ifood'
  | 'integrations'
  | 'support'
  | 'print-queue'
  | 'history'
  | 'settings';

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
  onBack
}: {
  module: OperationsModule;
  business: Business;
  access: AccessSummary;
  onBack: () => void;
  profilePhoto?: string;
}) {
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

  switch (module) {
    case 'menu':
      return <MenuManager business={business} onBack={onBack} />;
    case 'kds':
      return <KitchenDisplay business={business} onBack={onBack} />;
    case 'hours':
      return <HoursPanel onBack={onBack} />;
    case 'scheduled':
      return <ScheduledPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />;
    case 'couriers':
      return <CouriersPanel onBack={onBack} />;
    case 'chat':
      return <ChatPanel onBack={onBack} />;
    case 'support':
      return <SupportPanel onBack={onBack} />;
    case 'print-queue':
      return <PrintQueuePanel onBack={onBack} />;
    case 'history':
      return <HistoricoPedidos business={business} />;
    case 'settings':
      return <AjustesPanel business={business} access={access} onBack={onBack} />;
    case 'ifood':
    case 'integrations':
      return <IfoodPanel businessId={business.id} onBack={onBack} />;
  }
}
