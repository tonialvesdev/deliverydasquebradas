import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { PLAN_NAMES, SOFTWARE_PLANS, type SoftwarePlanId } from '../../config/planos';
import {
  api,
  type AdminCategoryId,
  type AdminMonthlyResult,
  type AdminSubscriptionAccount,
  type AdminSubscriptions
} from '../../services/api/client';
import { parseBrl } from '../../utils/money';
import { LoadingRows } from '../ui';
import {
  ACobrar,
  baixarCsv,
  Conversao,
  diasSemPedido,
  LojasParadas,
  RecebimentosFora,
  SITUACAO_CSV
} from './AssinaturasExtras';
import { CuponsPlanos, Implantacao, Satisfacao, ValorPorCliente } from './AssinaturasRetencao';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
const contas = (count: number) => `${count} conta${count === 1 ? '' : 's'}`;

/** Cor fixa de cada categoria (paleta validada para daltonismo, no claro e no escuro): segue o plano, nunca a posição. */
const COR: Record<AdminCategoryId, string> = {
  essential: 'var(--viz-1)',
  crm: 'var(--viz-2)',
  crm_ai: 'var(--viz-3)',
  meta_pixel: 'var(--viz-4)',
  traffic_management: 'var(--viz-5)'
};
const NOME_CURTO: Record<AdminCategoryId, string> = {
  essential: 'Essencial',
  crm: 'CRM',
  crm_ai: 'CRM AI',
  meta_pixel: 'Pixel',
  traffic_management: 'Tráfego'
};

type Filtro = 'all' | AdminSubscriptionAccount['situation'];
const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'Ativas' },
  { id: 'manual', label: 'Ativadas à mão' },
  { id: 'trial', label: 'Teste grátis' },
  { id: 'inactive', label: 'Inativas' }
];

function situacao(account: AdminSubscriptionAccount) {
  if (account.situation === 'active') return account.endsAt ? `Paga até ${day(account.endsAt)}` : 'Ativa';
  if (account.situation === 'manual')
    return `Ativada à mão${account.endsAt ? ` até ${day(account.endsAt)}` : ''}, sem pagamento pelo sistema`;
  if (account.situation === 'trial') return `Teste grátis até ${day(account.trialEndsAt)}`;
  switch (account.reason) {
    case 'trial_ended':
      return `Teste acabou em ${day(account.trialEndsAt)} sem assinar`;
    case 'expired':
      return `Venceu em ${day(account.endsAt)}`;
    case 'cancelled':
      return account.endsAt ? `Cancelada (até ${day(account.endsAt)})` : 'Cancelada';
    case 'past_due':
      return 'Pagamento atrasado';
    case 'pending':
      return 'Aguardando pagamento';
    default:
      return 'Inativa';
  }
}

/** "Hoje", "Há 3 dias" ou "Nunca" (sem nenhum pedido). */
function ultimoPedido(account: AdminSubscriptionAccount) {
  const dias = diasSemPedido(account);
  return dias === null ? 'Nunca' : dias === 0 ? 'Hoje' : dias === 1 ? 'Ontem' : `Há ${dias} dias`;
}

const COBRANCA: Record<NonNullable<AdminSubscriptionAccount['billing']>, string> = {
  card: 'Cartão, renova sozinho',
  card_cancelled: 'Cartão, renovação cancelada',
  manual: 'Pix, mês a mês'
};

/** Pizza (rosca) das assinaturas ativas por plano do sistema. */
export function PizzaPlanos({ data }: { data: AdminSubscriptions }) {
  const [ativo, setAtivo] = useState<AdminCategoryId | null>(null);
  const fatias = data.categories.filter((item) => SOFTWARE_PLANS.includes(item.id as SoftwarePlanId));
  const total = fatias.reduce((sum, item) => sum + item.active, 0);
  const raio = 70;
  const volta = 2 * Math.PI * raio;
  const folga = fatias.filter((item) => item.active > 0).length > 1 ? 2 : 0;
  const foco = fatias.find((item) => item.id === ativo);
  let inicio = 0;
  return (
    <figure className="crm-chart crm-pizza adm-grafico">
      <figcaption>
        <strong>Planos ativos</strong>
        <span>Assinaturas pagas do sistema, por plano.</span>
      </figcaption>
      <div className="crm-pizza-body">
        <svg viewBox="0 0 180 180" role="img" aria-label="Pizza das assinaturas ativas por plano">
          <circle className="crm-pizza-track" cx="90" cy="90" r={raio} />
          <g transform="rotate(-90 90 90)">
            {fatias.map((item) => {
              if (!item.active) return null;
              const tamanho = (item.active / total) * volta;
              const traco = Math.max(tamanho - folga, 0.5);
              const texto = `${item.name}: ${item.active} (${percent(item.active, total)}%)`;
              const fatia = (
                <circle
                  key={item.id}
                  className={`crm-pizza-slice${ativo && ativo !== item.id ? ' is-dim' : ''}`}
                  style={{ stroke: COR[item.id] }}
                  cx="90"
                  cy="90"
                  r={raio}
                  strokeDasharray={`${traco} ${volta - traco}`}
                  strokeDashoffset={-inicio}
                  tabIndex={0}
                  aria-label={texto}
                  onMouseEnter={() => setAtivo(item.id)}
                  onMouseLeave={() => setAtivo(null)}
                  onFocus={() => setAtivo(item.id)}
                  onBlur={() => setAtivo(null)}
                >
                  <title>{texto}</title>
                </circle>
              );
              inicio += tamanho;
              return fatia;
            })}
          </g>
          <text x="90" y="86" textAnchor="middle" className="crm-pizza-number">
            {foco ? foco.active : total}
          </text>
          <text x="90" y="106" textAnchor="middle" className="crm-pizza-caption">
            {foco ? `${percent(foco.active, total)}% ${foco.name}` : total === 1 ? 'ativa' : 'ativas'}
          </text>
        </svg>
        <ul className="crm-pizza-legend">
          {fatias.map((item) => (
            <li
              key={item.id}
              className={ativo && ativo !== item.id ? 'is-dim' : undefined}
              onMouseEnter={() => item.active && setAtivo(item.id)}
              onMouseLeave={() => setAtivo(null)}
            >
              <i className="crm-swatch" style={{ background: COR[item.id] }} aria-hidden="true" />
              <span>{item.name}</span>
              <strong>{item.active}</strong>
              <small>{percent(item.active, total)}%</small>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

const LEDS = 12;

/** Barras de LED: em cada categoria, as ativas acesas e as que já assinaram e saíram em meia-luz. */
function LedCategorias({ data }: { data: AdminSubscriptions }) {
  const maximo = Math.max(1, ...data.categories.map((item) => item.ever));
  return (
    <figure className="crm-chart crm-som adm-grafico">
      <figcaption>
        <strong>Assinaturas por categoria</strong>
        <span>Acesas: ativas agora. Meia-luz: já assinaram e hoje estão sem.</span>
      </figcaption>
      <div className="crm-som-bars adm-leds" role="img" aria-label="Assinaturas ativas e antigas por categoria">
        {data.categories.map((item, coluna) => {
          const acesas = item.active ? Math.max(1, Math.round((item.active / maximo) * LEDS)) : 0;
          const todas = item.ever ? Math.max(acesas, Math.round((item.ever / maximo) * LEDS)) : 0;
          const dica = `${item.name}: ${item.active} ativa${item.active === 1 ? '' : 's'} de ${item.ever} que já assinaram`;
          return (
            <div key={item.id} className="crm-som-col" title={dica} aria-label={dica}>
              <span className="crm-som-value">
                {item.active}
                <small> de {item.ever}</small>
              </span>
              <div className="crm-som-leds" style={{ ['--col' as string]: coluna }}>
                {Array.from({ length: LEDS }, (_, indice) => (
                  <i
                    key={indice}
                    className={indice < acesas ? 'is-on' : indice < todas ? 'is-past' : undefined}
                    style={{ ['--led' as string]: indice }}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="crm-som-label">{NOME_CURTO[item.id]}</span>
            </div>
          );
        })}
      </div>
      <ul className="adm-legenda" aria-hidden="true">
        <li>
          <i className="is-on" /> Ativas
        </li>
        <li>
          <i className="is-past" /> Já assinaram
        </li>
      </ul>
    </figure>
  );
}

type Passo = { id: string; label: string; valor: number; tipo: 'receita' | 'total' | 'custo' | 'lucro'; cor?: string };

/**
 * Resultado do mês em cascata: cada plano soma na receita, a IA e os custos fixos descontam, e a última barra é o
 * lucro real. Barras deitadas (cabem no celular), com o valor escrito ao lado.
 */
function ResultadoDoMes({ data }: { data: AdminSubscriptions }) {
  const passos: Passo[] = [
    ...data.categories
      .filter((item) => item.revenueBrl > 0)
      .map((item) => ({
        id: item.id,
        label: item.name,
        valor: item.revenueBrl,
        tipo: 'receita' as const,
        cor: COR[item.id]
      })),
    { id: 'receita', label: 'Receita do mês', valor: data.revenueBrl, tipo: 'total' },
    { id: 'ia', label: 'IA (previsão do mês)', valor: data.aiCostProjectedBrl, tipo: 'custo' },
    ...data.fixedCosts.map((item) => ({
      id: item.id,
      label: item.name,
      valor: item.monthlyBrl,
      tipo: 'custo' as const
    })),
    { id: 'lucro', label: data.profitBrl >= 0 ? 'Lucro real' : 'Prejuízo', valor: data.profitBrl, tipo: 'lucro' }
  ];
  let corrente = 0;
  const barras = passos.map((passo) => {
    let de = 0;
    let ate = 0;
    if (passo.tipo === 'receita') {
      de = corrente;
      ate = corrente += passo.valor;
    } else if (passo.tipo === 'total') {
      ate = corrente;
    } else if (passo.tipo === 'custo') {
      de = corrente;
      ate = corrente -= passo.valor;
    } else {
      ate = passo.valor;
    }
    return { ...passo, de, ate };
  });
  const baixo = Math.min(0, ...barras.map((item) => Math.min(item.de, item.ate)));
  const alto = Math.max(1, ...barras.map((item) => Math.max(item.de, item.ate)));
  const escala = (valor: number) => ((valor - baixo) / (alto - baixo)) * 100;
  return (
    <figure className="crm-chart adm-grafico adm-cascata">
      <figcaption>
        <strong>Resultado do mês</strong>
        <span>A receita das assinaturas, menos a IA e os custos fixos: o que sobra é o lucro real.</span>
      </figcaption>
      <ol>
        {barras.map((barra) => {
          const sinal = barra.tipo === 'custo' ? '−' : barra.tipo === 'receita' ? '+' : '';
          const texto = `${barra.label}: ${sinal}${brl(Math.abs(barra.valor))}`;
          return (
            <li key={barra.id} className={`is-${barra.tipo}${barra.valor < 0 ? ' is-negativo' : ''}`} title={texto}>
              <span className="adm-cascata-nome">{barra.label}</span>
              <span className="adm-cascata-trilho" aria-hidden="true">
                {baixo < 0 && <b className="adm-cascata-zero" style={{ left: `${escala(0)}%` }} />}
                <i
                  style={{
                    left: `${escala(Math.min(barra.de, barra.ate))}%`,
                    width: `${Math.max(0.6, escala(Math.max(barra.de, barra.ate)) - escala(Math.min(barra.de, barra.ate)))}%`,
                    ...(barra.cor ? { background: barra.cor } : {})
                  }}
                />
              </span>
              <strong className="adm-cascata-valor">
                {sinal}
                {brl(Math.abs(barra.valor))}
              </strong>
            </li>
          );
        })}
      </ol>
      <p className="adm-nota">
        Receita: o que entrou no mês pelo Pix e pelo cartão dos planos. Plano ativado à mão no painel não conta. IA até
        hoje: {brl(data.aiCostBrl)} ({Math.round(data.monthElapsed * 100)}% do mês); a previsão segue o mesmo ritmo até
        o fim do mês, com o dólar a {brl(data.usdBrl)}.
      </p>
    </figure>
  );
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro'
];
const partesDoMes = (month: string) => month.split('-').map(Number) as [number, number];
const mesCurto = (month: string) => {
  const [ano, mes] = partesDoMes(month);
  return `${MESES[mes - 1]}/${String(ano).slice(2)}`;
};
const mesLongo = (month: string) => {
  const [ano, mes] = partesDoMes(month);
  return `${MESES_LONGOS[mes - 1]} de ${ano}`;
};
/** Gastos do mês: a IA (prevista, no mês em andamento) mais os custos fixos. */
const gastosDo = (mes: AdminMonthlyResult) => mes.aiCostProjectedBrl + mes.fixedCostsBrl;

/**
 * Histórico mês a mês. Cada coluna tem a altura da receita do mês, dividida no que foi gasto (cinza, como na
 * cascata) e no que sobrou (verde). No mês com prejuízo, a receita inteira foi para os gastos e o que faltou desce
 * abaixo da linha do zero, em vermelho. O mês em andamento conta a previsão da IA e aparece como parcial.
 */
/** `compacto`: só o gráfico (o Início da administração), sem a tabela nem a nota. */
export function HistoricoMensal({ data, compacto = false }: { data: AdminSubscriptions; compacto?: boolean }) {
  const meses = data.history.slice(-12);
  const alto = Math.max(1, ...meses.map((mes) => mes.revenueBrl));
  const prejuizoMaior = Math.max(0, ...meses.map((mes) => -mes.profitBrl));
  // Abaixo do zero cabe o maior prejuízo; um prejuízo pequeno ainda ganha uma faixa visível (3% da altura).
  const fundo = prejuizoMaior > 0 ? Math.max(prejuizoMaior, alto * 0.03) : 0;
  const escala = (valor: number) => (valor / (alto + fundo)) * 100;
  /** Altura da barra em %: um valor acima de zero nunca some (pelo menos uns 4 px). */
  const altura = (valor: number) => (valor > 0 ? Math.max(escala(valor), 2.2) : 0);
  const zero = escala(fundo);
  const primeiro = data.history[0];
  return (
    <figure className="crm-chart adm-grafico adm-historico">
      <figcaption>
        <strong>Histórico mês a mês</strong>
        <span>
          Quanto entrou (a coluna inteira), quanto foi gasto com IA e custos fixos e quanto sobrou. O mês que acabou
          fica guardado como fechou.
        </span>
      </figcaption>
      <ul className="adm-legenda">
        <li>
          <i className="is-gasto" aria-hidden="true" />
          Gastos
        </li>
        <li>
          <i className="is-lucro" aria-hidden="true" />
          Lucro
        </li>
        {prejuizoMaior > 0 && (
          <li>
            <i className="is-prejuizo" aria-hidden="true" />
            Prejuízo
          </li>
        )}
      </ul>
      <div
        className={`adm-historico-area${meses.length > 6 ? ' is-muitos' : ''}`}
        role="img"
        aria-label={`Receita, gastos e lucro de ${meses.length} ${meses.length === 1 ? 'mês' : 'meses'}; os valores estão na tabela abaixo.`}
      >
        <span className="adm-historico-topo">{brl(alto)}</span>
        <b className="adm-historico-zero" style={{ bottom: `${zero}%` }} aria-hidden="true" />
        {meses.map((mes) => {
          const gastos = gastosDo(mes);
          const coberto = Math.min(gastos, mes.revenueBrl);
          const lucro = Math.max(0, mes.profitBrl);
          const prejuizo = Math.max(0, -mes.profitBrl);
          const resultado = mes.profitBrl < 0 ? `prejuízo de ${brl(prejuizo)}` : `lucro de ${brl(mes.profitBrl)}`;
          const dica = `${mesLongo(mes.month)}${mes.closed ? '' : ' (até agora)'}: receita ${brl(mes.revenueBrl)}, gastos ${brl(gastos)} (IA ${brl(mes.aiCostProjectedBrl)} e fixos ${brl(mes.fixedCostsBrl)}), ${resultado}`;
          return (
            <div key={mes.month} className={`adm-historico-mes${mes.closed ? '' : ' is-parcial'}`} title={dica}>
              <span className="adm-historico-coluna" aria-hidden="true">
                {coberto > 0 && (
                  <i
                    className={`is-gasto${lucro > 0 ? '' : ' is-topo'}`}
                    style={{ bottom: `${zero}%`, height: `${escala(coberto)}%` }}
                  />
                )}
                {lucro > 0 && (
                  <i
                    className="is-lucro is-topo"
                    style={{ bottom: `${zero + escala(coberto)}%`, height: `${escala(lucro)}%` }}
                  />
                )}
                {prejuizo > 0 && (
                  <i
                    className="is-prejuizo"
                    style={{ bottom: `${zero - altura(prejuizo)}%`, height: `${altura(prejuizo)}%` }}
                  />
                )}
              </span>
              <span className="adm-historico-rotulo">
                {mesCurto(mes.month)}
                {!mes.closed && <small>parcial</small>}
              </span>
            </div>
          );
        })}
      </div>
      {!compacto && (
        <div className="admin-ai-costs-scroll adm-tabela">
          <table aria-label="Resultado de cada mês">
            <thead>
              <tr>
                <th>Mês</th>
                <th>Receita</th>
                <th>IA</th>
                <th>Custos fixos</th>
                <th>Lucro</th>
                <th>Margem</th>
                <th>Contas pagas</th>
              </tr>
            </thead>
            <tbody>
              {[...data.history].reverse().map((mes) => (
                <tr key={mes.month}>
                  <td>
                    <strong>{mesLongo(mes.month)}</strong>
                    {!mes.closed && <small>Até agora, com a IA pela previsão do mês</small>}
                  </td>
                  <td>{brl(mes.revenueBrl)}</td>
                  <td>{brl(mes.aiCostProjectedBrl)}</td>
                  <td>{brl(mes.fixedCostsBrl)}</td>
                  <td className={mes.profitBrl < 0 ? 'adm-negativo' : undefined}>{brl(mes.profitBrl)}</td>
                  <td>{mes.revenueBrl > 0 ? `${percent(mes.profitBrl, mes.revenueBrl)}%` : '—'}</td>
                  <td>{mes.accounts.active}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!compacto && data.history.length === 1 && primeiro && (
        <p className="adm-nota">
          O histórico começou em {mesLongo(primeiro.month)}. Na virada de cada mês (meia-noite do dia 1º, horário de
          Brasília), o mês que acabou fica guardado aqui com o custo final da IA.
        </p>
      )}
    </figure>
  );
}

type LinhaCusto = { id?: string; name: string; valor: string };
const paraLinhas = (data: AdminSubscriptions): LinhaCusto[] =>
  data.fixedCosts.length
    ? data.fixedCosts.map((item) => ({
        id: item.id,
        name: item.name,
        valor: item.monthlyBrl.toFixed(2).replace('.', ',')
      }))
    : [{ name: 'Servidor (Hostinger)', valor: '' }];

/** Custos fixos do mês (servidor, domínio, ferramentas): entram no resultado. */
function CustosFixos({ data, onSalvo }: { data: AdminSubscriptions; onSalvo: () => void }) {
  const [linhas, setLinhas] = useState<LinhaCusto[]>(() => paraLinhas(data));
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const mudar = (indice: number, campo: 'name' | 'valor', valor: string) =>
    setLinhas((atual) => atual.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)));

  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    const itens = linhas
      .filter((linha) => linha.name.trim() || linha.valor.trim())
      .map((linha) => ({ id: linha.id, name: linha.name.trim(), monthlyBrl: parseBrl(linha.valor) }));
    if (itens.some((item) => !item.name)) return setAviso('Dê um nome a cada custo.');
    setSalvando(true);
    setAviso('');
    try {
      const salvo = await api.saveFixedCosts(itens);
      // As linhas novas ganham o id do servidor (salvar de novo não duplica).
      setLinhas(paraLinhas({ ...data, fixedCosts: salvo.fixedCosts }));
      setAviso('Custos salvos.');
      onSalvo();
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form className="adm-custos" onSubmit={salvar} aria-labelledby="custos-fixos">
      <h2 id="custos-fixos">Custos fixos do mês</h2>
      <p>Servidor, domínio e ferramentas pagas todo mês. A IA já entra sozinha, pelo uso das lojas.</p>
      {linhas.map((linha, indice) => (
        <div key={linha.id ?? `nova-${indice}`} className="adm-custo-linha">
          <label>
            <span>Custo</span>
            <input
              value={linha.name}
              maxLength={60}
              onChange={(event) => mudar(indice, 'name', event.target.value)}
              placeholder="Ex.: Servidor (Hostinger)"
            />
          </label>
          <label>
            <span>Valor por mês</span>
            <input
              value={linha.valor}
              inputMode="decimal"
              onChange={(event) => mudar(indice, 'valor', event.target.value)}
              placeholder="R$ 0,00"
            />
          </label>
          <button
            type="button"
            aria-label={`Tirar ${linha.name || 'este custo'}`}
            onClick={() => setLinhas((atual) => atual.filter((_, i) => i !== indice))}
          >
            Tirar
          </button>
        </div>
      ))}
      <div className="adm-custos-acoes">
        <button type="button" onClick={() => setLinhas((atual) => [...atual, { name: '', valor: '' }])}>
          Adicionar custo
        </button>
        <button type="submit" className="primary" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar custos'}
        </button>
        {aviso && <span role="status">{aviso}</span>}
      </div>
    </form>
  );
}

/**
 * Assinaturas (só o administrador): quantas contas estão ativas, em teste e inativas (com filtro e a lista), os
 * planos ativos em pizza e em barras de LED, o resultado do mês (receita, gastos com IA e servidor, lucro real) e o
 * histórico mês a mês.
 */
export function AssinaturasPanel() {
  const [data, setData] = useState<AdminSubscriptions | null>(null);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('all');
  const [plano, setPlano] = useState<SoftwarePlanId | 'all'>('all');
  const [busca, setBusca] = useState('');
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let vivo = true;
    api
      .adminSubscriptions()
      .then((resultado) => vivo && setData(resultado))
      .catch((reason) => vivo && setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      vivo = false;
    };
  }, [versao]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR');
    return (data?.accounts ?? [])
      .filter((item) => filtro === 'all' || item.situation === filtro)
      .filter((item) => plano === 'all' || item.planId === plano)
      .filter(
        (item) => !termo || `${item.name} ${item.email} ${item.businessName}`.toLocaleLowerCase('pt-BR').includes(termo)
      )
      .sort((a, b) => b.monthlyBrl - a.monthlyBrl || b.createdAt.localeCompare(a.createdAt));
  }, [data, filtro, plano, busca]);

  if (erro)
    return (
      <p className="admin-error" role="alert">
        {erro}
      </p>
    );
  if (!data) return <LoadingRows rows={5} label="Carregando as assinaturas…" />;

  const total = data.counts.active + (data.counts.manual ?? 0) + data.counts.trial + data.counts.inactive;
  const gastos = data.aiCostProjectedBrl + data.fixedCostsBrl;
  const contagem: Record<Filtro, number> = { all: total, manual: 0, ...data.counts };

  return (
    <section className="adm-assinaturas" aria-label="Assinaturas">
      <div className="adm-numeros">
        <div>
          <span>Receita do mês</span>
          <strong>{brl(data.revenueBrl)}</strong>
          <small>Pago pelo sistema · {contas(data.counts.active)} com plano pago</small>
        </div>
        <div>
          <span>Gastos do mês</span>
          <strong>{brl(gastos)}</strong>
          <small>
            IA {brl(data.aiCostProjectedBrl)} + fixos {brl(data.fixedCostsBrl)}
          </small>
        </div>
        <div className={data.profitBrl < 0 ? 'is-negativo' : 'is-lucro'}>
          <span>{data.profitBrl < 0 ? 'Prejuízo do mês' : 'Lucro real do mês'}</span>
          <strong>{brl(data.profitBrl)}</strong>
          <small>
            {data.revenueBrl > 0 ? `${percent(data.profitBrl, data.revenueBrl)}% da receita` : 'Sem receita ainda'}
          </small>
        </div>
      </div>

      <ACobrar data={data} />

      <div className="adm-filtros" role="group" aria-label="Filtrar contas pela situação da assinatura">
        {FILTROS.filter((item) => item.id !== 'manual' || contagem.manual > 0).map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filtro === item.id}
            className={filtro === item.id ? 'is-active' : undefined}
            onClick={() => setFiltro(item.id)}
          >
            {item.label} <b>{contagem[item.id]}</b>
          </button>
        ))}
      </div>

      <div className="adm-graficos">
        <PizzaPlanos data={data} />
        <LedCategorias data={data} />
      </div>

      {data.funnel && data.funnel.length > 0 && <Conversao funnel={data.funnel} />}

      <div className="adm-graficos adm-resultado">
        <ResultadoDoMes data={data} />
        <div className="adm-coluna">
          <CustosFixos data={data} onSalvo={() => setVersao((valor) => valor + 1)} />
          <RecebimentosFora data={data} onMudou={() => setVersao((valor) => valor + 1)} />
        </div>
      </div>

      {data.history.length > 0 && <HistoricoMensal data={data} />}

      <LojasParadas data={data} />

      <Implantacao data={data} />

      <div className="adm-graficos adm-resultado">
        <ValorPorCliente data={data} />
        <CuponsPlanos />
      </div>

      <Satisfacao />

      <div className="admin-toolbar adm-lista-filtros">
        <input
          value={busca}
          onChange={(event) => setBusca(event.target.value)}
          placeholder="Buscar por nome, e-mail ou loja"
          aria-label="Buscar conta"
        />
        <label>
          <span>Plano</span>
          <select value={plano} onChange={(event) => setPlano(event.target.value as SoftwarePlanId | 'all')}>
            <option value="all">Todos os planos</option>
            {SOFTWARE_PLANS.map((id) => (
              <option key={id} value={id}>
                {PLAN_NAMES[id]}
              </option>
            ))}
          </select>
        </label>
        <span>
          {lista.length} de {total} contas
        </span>
        <span className="adm-baixar">
          <button
            type="button"
            onClick={() =>
              baixarCsv(`maispedidos-contas-${data.month}.csv`, [
                ['Loja', 'Responsável', 'E-mail', 'Situação', 'Plano', 'Valor por mês', 'Vence em', 'Último pedido'],
                ...lista.map((item) => [
                  item.businessName,
                  item.name,
                  item.email,
                  SITUACAO_CSV[item.situation],
                  item.planId ? PLAN_NAMES[item.planId] : '',
                  item.monthlyBrl,
                  day(item.endsAt ?? item.trialEndsAt),
                  day(item.lastOrderAt)
                ])
              ])
            }
          >
            Baixar contas (planilha)
          </button>
          <button
            type="button"
            onClick={() =>
              baixarCsv(`maispedidos-resultado-mensal-${data.month}.csv`, [
                ['Mês', 'Receita', 'IA', 'Custos fixos', 'Lucro', 'Contas pagas', 'Fechado'],
                ...data.history.map((mes) => [
                  mes.month,
                  mes.revenueBrl,
                  mes.aiCostProjectedBrl,
                  mes.fixedCostsBrl,
                  mes.profitBrl,
                  String(mes.accounts.active),
                  mes.closed ? 'sim' : 'não (mês em andamento)'
                ])
              ])
            }
          >
            Baixar resultado mês a mês
          </button>
        </span>
      </div>

      {lista.length === 0 ? (
        <p className="admin-empty">Nenhuma conta neste filtro.</p>
      ) : (
        <div className="admin-ai-costs-scroll adm-tabela">
          <table aria-label="Contas">
            <thead>
              <tr>
                <th>Conta</th>
                <th>Situação</th>
                <th>Plano</th>
                <th>Valor por mês</th>
                <th>Cobrança</th>
                <th>Último pedido</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.businessName || item.name}</strong>
                    <small>
                      {item.name} · {item.email}
                    </small>
                  </td>
                  <td>
                    <span className={`adm-situacao is-${item.situation}`}>{situacao(item)}</span>
                  </td>
                  <td>
                    {item.planId ? PLAN_NAMES[item.planId] : '—'}
                    {(item.pixel || item.traffic) && (
                      <small>
                        {[item.pixel && 'Pixel da Meta', item.traffic && 'Gestão de tráfego']
                          .filter(Boolean)
                          .join(' + ')}
                      </small>
                    )}
                  </td>
                  <td>{item.monthlyBrl > 0 ? brl(item.monthlyBrl) : '—'}</td>
                  <td>{item.situation === 'manual' ? 'Sem pagamento' : item.billing ? COBRANCA[item.billing] : '—'}</td>
                  <td>{ultimoPedido(item)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
