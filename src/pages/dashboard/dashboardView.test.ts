import { describe, expect, it } from 'vitest';
import type { AccessSummary } from '../../types';
import { searchForEntry, searchForModuleId, viewFromSearch, viewKey } from './dashboardView';
import { aliasTab, entryBySlug, LISTED_MODULES, MODULE_GROUPS, MODULES, searchModules } from './moduleCatalog';

type Access = Pick<AccessSummary, 'permissions' | 'agents'>;
const dono: Access = {
  permissions: ['orders', 'menu', 'kitchen', 'customers', 'marketing', 'reports', 'settings', 'team', 'ai'],
  agents: []
};
const atendente: Access = { permissions: ['orders'], agents: [] };

describe('catálogo de módulos', () => {
  it('cada módulo tem endereço e identificador únicos e pertence a um grupo que existe', () => {
    expect(new Set(MODULES.map((entry) => entry.slug)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((entry) => entry.id)).size).toBe(MODULES.length);
    const grupos = MODULE_GROUPS.map((group) => group.id);
    for (const entry of MODULES) {
      expect(grupos, `grupo de ${entry.id}`).toContain(entry.group);
      expect(entry.slug, `endereço de ${entry.id}`).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('nenhum grupo fica vazio e os nomes não se repetem', () => {
    for (const group of MODULE_GROUPS) expect(MODULES.some((entry) => entry.group === group.id)).toBe(true);
    expect(new Set(MODULES.map((entry) => entry.label)).size).toBe(MODULES.length);
  });

  it('o painel é o gestor de pedidos e o que a operação precisa (sem WhatsApp, CRM, caixa, cupons nem IA)', () => {
    expect(LISTED_MODULES.map((entry) => entry.slug)).toEqual([
      'pdv',
      'historico',
      'cozinha',
      'agendados',
      'entregadores',
      'fila-de-impressao',
      'cardapio',
      'configuracoes',
      'areas-de-entrega',
      'horarios',
      'impressora',
      'integracoes',
      'suporte',
      'conta',
      'planos'
    ]);
    for (const slug of [
      'whatsapp',
      'clientes',
      'caixa',
      'cupons',
      'promocoes',
      'estoque',
      'equipe-ia',
      'notas-fiscais'
    ])
      expect(entryBySlug(slug), slug).toBeUndefined();
  });

  it('a busca acha o módulo pelo nome, por outros nomes e sem acento', () => {
    const nomes = (termo: string) => searchModules(MODULES, termo).map((entry) => entry.id);
    expect(nomes('pdv')).toContain('pdv');
    expect(nomes('gestor de pedidos')).toContain('pdv');
    expect(nomes('kds')).toEqual(['kds']);
    expect(nomes('horario de funcionamento')).toEqual(['hours']);
    expect(nomes('ifood')).toEqual(['settings', 'integrations']);
    expect(nomes('zzz-nada')).toEqual([]);
  });
});

describe('tela do painel pelo endereço', () => {
  it('sem parâmetro, ou com endereço desconhecido ou de módulo removido, abre o Início', () => {
    expect(viewFromSearch('', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=nao-existe', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=visao-geral', dono).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?outra=coisa', dono).entry).toBeNull();
  });

  it('abre telas, módulos e a conta pelo endereço', () => {
    expect(viewFromSearch('?tela=pdv', dono).view).toEqual({ kind: 'pdv' });
    expect(viewFromSearch('?tela=cozinha', dono).view).toEqual({ kind: 'module', module: 'kds' });
    expect(viewFromSearch('?tela=areas-de-entrega', dono).view).toEqual({ kind: 'delivery' });
    expect(viewFromSearch('?tela=chat', dono).view).toEqual({ kind: 'module', module: 'chat' });
    expect(viewFromSearch('?tela=conta', dono).view).toEqual({ kind: 'account' });
  });

  it('quem não tem permissão cai no Início; módulos mostram a própria tela de sem acesso', () => {
    expect(viewFromSearch('?tela=areas-de-entrega', atendente).view).toEqual({ kind: 'home' });
    expect(viewFromSearch('?tela=pdv', atendente).view).toEqual({ kind: 'pdv' });
    expect(viewFromSearch('?tela=cardapio', atendente).view).toEqual({ kind: 'module', module: 'menu' });
  });

  it('planos é outra página: o endereço do painel não abre nada', () => {
    expect(viewFromSearch('?tela=planos', dono).view).toEqual({ kind: 'home' });
  });

  it('o endereço gerado para um módulo volta a abrir o mesmo módulo', () => {
    for (const entry of MODULES.filter((item) => item.action.kind !== 'plans')) {
      const { entry: aberto } = viewFromSearch(searchForEntry(entry), dono);
      expect(aberto?.id, entry.id).toBe(entry.id);
    }
    expect(searchForEntry(null)).toBe('');
    expect(searchForModuleId('pdv')).toBe('?tela=pdv');
  });

  it('a chave da tela muda entre telas', () => {
    expect(viewKey(viewFromSearch('?tela=pdv', dono).view)).not.toBe(
      viewKey(viewFromSearch('?tela=cozinha', dono).view)
    );
  });

  it('o endereço antigo do iFood abre a tela da integração', () => {
    expect(viewFromSearch('?tela=ifood', dono).view).toEqual({ kind: 'module', module: 'integrations' });
    expect(aliasTab('ifood')).toBe('ifood');
  });
});
