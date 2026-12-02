import type { MenuCatalogProduct } from '../../services/menuCatalog';

/**
 * Regras da tela de cardápio que não dependem de tela: em que situação o item está, a lista filtrada e os grupos de
 * complementos vistos de uma vez (o mesmo grupo usado em vários itens aparece uma vez só, com "usado em N itens").
 */

export type SituacaoItem = 'venda' | 'esgotado' | 'pausado';
export type FiltroSituacao = 'todos' | SituacaoItem;

/** Pausado some da vitrine; esgotado aparece apagado e não dá para pedir. */
export const situacaoDoItem = (item: MenuCatalogProduct): SituacaoItem =>
  item.available === false ? 'pausado' : item.soldOut ? 'esgotado' : 'venda';

export const NOME_SITUACAO: Record<SituacaoItem, string> = {
  venda: 'À venda',
  esgotado: 'Esgotado',
  pausado: 'Pausado'
};

const comparavel = (valor: string) => valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').trim();

/** Itens da categoria escolhida (ou de todas, sem categoria), pela busca e pela situação. */
export function filtrarItens(
  itens: MenuCatalogProduct[],
  filtro: { categoria: string | null; busca: string; situacao: FiltroSituacao }
) {
  const termo = comparavel(filtro.busca);
  return itens.filter(
    (item) =>
      (!filtro.categoria || comparavel(item.category) === comparavel(filtro.categoria)) &&
      (!termo || comparavel(`${item.name} ${item.description}`).includes(termo)) &&
      (filtro.situacao === 'todos' || situacaoDoItem(item) === filtro.situacao)
  );
}

export type OpcaoDoGrupo = { nome: string; preco: number; disponivel: boolean };

export type GrupoDeComplementos = {
  /** Chave do grupo: o nome, sem acento e sem diferença de maiúsculas. */
  chave: string;
  nome: string;
  obrigatorio: boolean;
  min: number;
  max: number;
  /** Itens que usam o grupo. */
  itens: { id: string; nome: string }[];
  opcoes: OpcaoDoGrupo[];
};

/**
 * Os grupos de complementos de todos os itens, juntando os de mesmo nome. Uma opção conta como indisponível só se
 * estiver indisponível em todos os itens que a usam. Pizzas ficam de fora (os grupos delas são montados dos tamanhos).
 */
export function gruposDeComplementos(itens: MenuCatalogProduct[]): GrupoDeComplementos[] {
  const grupos = new Map<string, GrupoDeComplementos>();
  for (const item of itens) {
    if (item.pizza) continue;
    for (const grupo of item.optionGroups ?? []) {
      const chave = comparavel(grupo.name);
      if (!chave) continue;
      const atual = grupos.get(chave) ?? {
        chave,
        nome: grupo.name.trim(),
        obrigatorio: grupo.min > 0,
        min: grupo.min,
        max: grupo.max,
        itens: [],
        opcoes: []
      };
      if (!atual.itens.some((usado) => usado.id === item.id)) atual.itens.push({ id: item.id, nome: item.name });
      for (const opcao of grupo.options) {
        const existente = atual.opcoes.find((outra) => comparavel(outra.nome) === comparavel(opcao.name));
        const disponivel = opcao.available !== false;
        if (existente) existente.disponivel = existente.disponivel || disponivel;
        else atual.opcoes.push({ nome: opcao.name.trim(), preco: opcao.price, disponivel });
      }
      grupos.set(chave, atual);
    }
  }
  return [...grupos.values()].sort((a, b) => b.itens.length - a.itens.length || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Liga ou desliga uma opção de um grupo em todos os itens que usam esse grupo. */
export function mudarOpcao(
  itens: MenuCatalogProduct[],
  chaveDoGrupo: string,
  nomeDaOpcao: string,
  disponivel: boolean
) {
  const opcaoAlvo = comparavel(nomeDaOpcao);
  return itens.map((item) => {
    if (item.pizza || !item.optionGroups?.some((grupo) => comparavel(grupo.name) === chaveDoGrupo)) return item;
    return {
      ...item,
      optionGroups: item.optionGroups.map((grupo) =>
        comparavel(grupo.name) !== chaveDoGrupo
          ? grupo
          : {
              ...grupo,
              options: grupo.options.map((opcao) => {
                if (comparavel(opcao.name) !== opcaoAlvo) return opcao;
                if (disponivel) {
                  const { available: _available, ...resto } = opcao;
                  return resto;
                }
                return { ...opcao, available: false };
              })
            }
      )
    };
  });
}

/** Aplica a mesma situação a vários itens (seleção em massa). */
export function mudarSituacao(itens: MenuCatalogProduct[], ids: Set<string>, situacao: SituacaoItem) {
  return itens.map((item) => {
    if (!ids.has(item.id)) return item;
    if (situacao === 'venda') return { ...item, available: true, soldOut: false };
    if (situacao === 'esgotado') return { ...item, available: true, soldOut: true };
    return { ...item, available: false };
  });
}
