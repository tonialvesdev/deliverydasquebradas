import type { OperationsModule } from '../../components/OperationsModulePanel';
import type { AccessSummary, AgentId } from '../../types';
import { allowedArea, entryArea, entryBySlug, MODULES, type ModuleEntry } from './moduleCatalog';

/**
 * Tela aberta no painel, tirada do endereço: /dashboard?tela=pdv.
 *
 * Antes a tela ficava só na memória da página: F5 no PDV voltava para o Início, o botão
 * Voltar do navegador saía do painel e não dava para salvar nos favoritos o caixa ou a cozinha.
 * Com a tela no endereço, recarregar mantém onde a pessoa estava e Voltar retorna à tela anterior.
 */
export type DashboardView =
  | { kind: 'home' }
  /** Visão geral, Diagnóstico e Seus pedidos são seções da mesma página; `section` é para onde rolar. */
  | { kind: 'overview'; section: string }
  | { kind: 'account' }
  | { kind: 'whatsapp' }
  | { kind: 'pdv' }
  | { kind: 'delivery' }
  | { kind: 'printer' }
  | { kind: 'module'; module: OperationsModule }
  | { kind: 'agent'; agent: AgentId };

export const VIEW_PARAM = 'tela';
export const AGENT_PARAM = 'agente';

type Access = Pick<AccessSummary, 'permissions' | 'agents'>;

const HOME = { view: { kind: 'home' } as DashboardView, entry: null as ModuleEntry | null };

/**
 * Tela e módulo do catálogo correspondentes ao endereço. Endereço desconhecido, tela sem
 * permissão ou agente indisponível caem no Início (o servidor confere a permissão de novo
 * em cada chamada; aqui é só para não mostrar uma tela que a pessoa não pode usar).
 * Sem `access` (o painel ainda está carregando), a permissão não é conferida.
 */
export function viewFromSearch(search: string, access?: Access): { view: DashboardView; entry: ModuleEntry | null } {
  const params = new URLSearchParams(search);
  const entry = entryBySlug(params.get(VIEW_PARAM) ?? '');
  if (!entry) return HOME;
  const { action } = entry;
  const allowed = !access || allowedArea(access.permissions, entryArea(entry));

  // Os módulos mostram a própria tela de "sem acesso", com a orientação de falar com o dono.
  if (action.kind === 'module') return { view: { kind: 'module', module: action.module }, entry };
  if (!allowed) return HOME;
  if (action.kind === 'view') return { view: { kind: action.view }, entry };
  if (action.kind === 'section') return { view: { kind: 'overview', section: action.id }, entry };
  if (action.kind === 'account') return { view: { kind: 'account' }, entry };
  if (action.kind === 'agent') {
    const wanted = (params.get(AGENT_PARAM) || action.agent) as AgentId;
    if (access && !access.agents.some((agent) => agent.id === wanted && agent.available)) return HOME;
    return { view: { kind: 'agent', agent: wanted }, entry };
  }
  // Planos é outra página (/planos), não uma tela do painel.
  return HOME;
}

/** Parte "?tela=…" do endereço de um módulo. O Início não tem parâmetro. */
export function searchForEntry(entry: ModuleEntry | null, agent?: AgentId): string {
  if (!entry) return '';
  const params = new URLSearchParams({ [VIEW_PARAM]: entry.slug });
  if (entry.action.kind === 'agent' && agent && agent !== entry.action.agent) params.set(AGENT_PARAM, agent);
  return `?${params.toString()}`;
}

/** Endereço de um módulo pelo id do catálogo (ex.: 'pdv', 'kds'). */
export function searchForModuleId(id: string, agent?: AgentId): string {
  return searchForEntry(MODULES.find((entry) => entry.id === id) ?? null, agent);
}

/** Identifica a tela para a transição de entrada: muda quando a tela muda, não quando a seção muda. */
export function viewKey(view: DashboardView): string {
  if (view.kind === 'module') return `module:${view.module}`;
  if (view.kind === 'agent') return `agent:${view.agent}`;
  return view.kind;
}
