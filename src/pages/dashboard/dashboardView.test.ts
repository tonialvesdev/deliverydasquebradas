import { describe, expect, it } from 'vitest';
import type { AccessSummary } from '../../types';
import { searchForEntry, searchForModuleId, viewFromSearch, viewKey } from './dashboardView';
import {
  aliasTab,
  entryBySlug,
  LISTED_MODULES,
  MODULE_GROUPS,
  MODULES,
  ORDERS_INSIGHTS_ENTRY,
  searchModules
} from './moduleCatalog';

type Access = Pick<AccessSummary, 'permissions' | 'agents'>;
const agente = (id: string, available: boolean) => ({ id, available }) as AccessSummary['agents'][number];
const dono: Access = {
  permissions: ['orders', 'menu', 'kitchen', 'customers', 'marketing', 'reports', 'settings', 'team', 'ai'],
  agents: [agente('bia', true), agente('lia', true), agente('max', false)]
};
const atendente: Access = { permissions: ['orders'], agents: [] };

describe('catálogo de módulos', () => {
  it('cada módulo tem endereço e identificador únicos e pertence a um grupo que existe', () => {
    const todos = [...MODULES, ORDERS_INSIGHTS_ENTRY];
    expect(new Set(todos.map((entry) => entry.slug)).size).toBe(todos.length);
    expect(new Set(todos.map((entry) => entry.id)).size).toBe(todos.length);
    const grupos = MODULE_GROUPS.map((group) => group.id);
    for (const entry of todos) {
      expect(grupos, `grupo de ${entry.id}`).toContain(entry.group);
      expect(entry.slug, `endereço de ${entry.id}`).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('nenhum grupo fica vazio e os nomes não se repetem', () => {
    for (const group of MODULE_GROUPS) expect(MODULES.some((entry) => entry.group === group.id)).toBe(true);
    expect(new Set(MODULES.map((entry) => entry.label)).size).toBe(MODULES.length);
  });

  it('a busca acha o módulo pelo nome novo, pelo nome antigo e sem acento', () => {
    const nomes = (termo: string) => searchModules(MODULES, termo).map((entry) => entry.id);
    expect(nomes('pdv')).toContain('pdv');
    expect(nomes('pedidos')).toContain('pdv');
    expect(nomes('gestor de cardapio')).toEqual(['menu']);
    expect(nomes('ficha técnica')).toContain('stock');
    expect(nomes('kds')).toEqual(['kds']);
    expect(nomes('horario de funcionamento')).toEqual(['hours']);
    expect(nomes('zzz-nada')).toEqual([]);
  });
});

describe('tela do painel pelo endereço', () => {
  it('sem parâmetro, ou com endereço desconhecido, abre o Início', () => {
    expect(viewFromSearch('', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=nao-existe', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?outra=coisa', dono).entry).toBeNull();
  });

  it('abre telas, módulos, seções e a conta pelo endereço', () => {
    expect(viewFromSearch('?tela=pdv', dono).view).toEqual({ kind: 'pdv' });
    expect(viewFromSearch('?tela=cozinha', dono).view).toEqual({ kind: 'module', module: 'kds' });
    expect(viewFromSearch('?tela=caixa', dono).view).toEqual({ kind: 'module', module: 'cash' });
    expect(viewFromSearch('?tela=areas-de-entrega', dono).view).toEqual({ kind: 'delivery' });
    expect(viewFromSearch('?tela=diagnostico', dono).view).toEqual({ kind: 'overview', section: 'diagnostico' });
    expect(viewFromSearch('?tela=seus-pedidos', dono).view).toEqual({ kind: 'overview', section: 'pedidos' });
    expect(viewFromSearch('?tela=conta', dono).view).toEqual({ kind: 'account' });
    expect(viewFromSearch('?tela=pdv', dono).entry?.id).toBe('pdv');
  });

  it('quem não tem permissão cai no Início; módulos mostram a própria tela de sem acesso', () => {
    expect(viewFromSearch('?tela=visao-geral', atendente).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=areas-de-entrega', atendente).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=pdv', atendente).view).toEqual({ kind: 'pdv' });
    expect(viewFromSearch('?tela=equipe', atendente).view).toEqual({ kind: 'module', module: 'team' });
  });

  it('agente: o padrão é a Bia, o escolhido vem no endereço e o indisponível volta para o Início', () => {
    expect(viewFromSearch('?tela=equipe-ia', dono).view).toEqual({ kind: 'agent', agent: 'bia' });
    expect(viewFromSearch('?tela=equipe-ia&agente=lia', dono).view).toEqual({ kind: 'agent', agent: 'lia' });
    expect(viewFromSearch('?tela=equipe-ia&agente=max', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=equipe-ia', atendente).view).toEqual({ kind: 'home' });
  });

  it('planos é outra página: o endereço do painel não abre nada', () => {
    expect(viewFromSearch('?tela=planos', dono).view).toEqual({ kind: 'home' });
  });

  it('enquanto o painel carrega (sem acesso conhecido), mantém a tela pedida', () => {
    expect(viewFromSearch('?tela=visao-geral').view).toEqual({ kind: 'overview', section: 'visao-geral' });
  });

  it('o endereço gerado para um módulo volta a abrir o mesmo módulo', () => {
    for (const entry of MODULES.filter((item) => item.action.kind !== 'plans')) {
      const { entry: aberto } = viewFromSearch(searchForEntry(entry), dono);
      expect(aberto?.id, entry.id).toBe(entry.id);
    }
    expect(searchForEntry(null)).toBe('');
    expect(searchForModuleId('pdv')).toBe('?tela=pdv');
    expect(searchForEntry(entryBySlug('equipe-ia')!, 'lia')).toBe('?tela=equipe-ia&agente=lia');
    expect(searchForEntry(entryBySlug('equipe-ia')!, 'bia')).toBe('?tela=equipe-ia');
  });

  it('a chave da tela muda entre telas, mas não entre seções da mesma página', () => {
    expect(viewKey(viewFromSearch('?tela=visao-geral', dono).view)).toBe(
      viewKey(viewFromSearch('?tela=diagnostico', dono).view)
    );
    expect(viewKey(viewFromSearch('?tela=caixa', dono).view)).not.toBe(
      viewKey(viewFromSearch('?tela=cozinha', dono).view)
    );
    expect(viewKey({ kind: 'agent', agent: 'lia' })).toBe('agent:lia');
  });
});

describe('telas juntadas e escondidas (2026-11-25)', () => {
  it('os endereços antigos abrem a tela nova na aba certa', () => {
    const casos: [string, string, string][] = [
      ['relacionamento', 'crm-customers', 'quadro'],
      ['respostas-automaticas', 'whatsapp-robot', 'respostas'],
      ['avisos', 'whatsapp-robot', 'avisos'],
      ['atendente-ia', 'whatsapp-robot', 'ia'],
      ['automacoes', 'customer-messages', 'automaticas'],
      ['campanhas', 'customer-messages', 'campanhas'],
      ['recuperador', 'customer-messages', 'carrinhos'],
      ['engenharia-de-cardapio', 'menu-performance', 'vendas'],
      ['relatorio-do-cardapio', 'menu-performance', 'visualizacoes'],
      ['previsao-e-compras', 'stock', 'compras']
    ];
    for (const [antigo, modulo, aba] of casos) {
      expect(viewFromSearch(`?tela=${antigo}`, dono).view, antigo).toEqual({ kind: 'module', module: modulo });
      expect(aliasTab(antigo), antigo).toBe(aba);
    }
  });

  it('o que está em pausa, ainda não pronto ou repetido fica fora das listas, mas o endereço abre', () => {
    const listados = LISTED_MODULES.map((entry) => entry.slug);
    for (const slug of ['clube-de-assinatura', 'comparar-com-o-mercado', 'diagnostico']) {
      expect(listados, slug).not.toContain(slug);
      expect(entryBySlug(slug), slug).toBeDefined();
    }
    expect(viewFromSearch('?tela=diagnostico', dono).view).toEqual({ kind: 'overview', section: 'diagnostico' });
    // As telas novas aparecem no menu.
    for (const slug of ['chat', 'desempenho-do-cardapio']) expect(listados, slug).toContain(slug);
    // Sem o WhatsApp no Delivery das Quebradas: as telas dele saem do menu, mas o endereço ainda abre.
    for (const slug of ['whatsapp', 'robo-do-whatsapp', 'mensagens-para-clientes']) {
      expect(listados, slug).not.toContain(slug);
      expect(entryBySlug(slug), slug).toBeDefined();
    }
  });
});
