import { useState, type FormEvent } from 'react';
import { PLAN_NAMES } from '../../config/planos';
import {
  api,
  type AdminCategoryId,
  type AdminExternalIncome,
  type AdminFunnel,
  type AdminSubscriptionAccount,
  type AdminSubscriptions
} from '../../services/api/client';
import { parseBrl } from '../../utils/money';
import { localDay } from '../../utils/coupons';

/**
 * O que ajuda a vender e a cuidar das contas, no painel de Assinaturas: quem cobrar nos próximos dias, a conversão
 * do mês, as lojas que pararam de vender, os recebimentos fora do sistema e as planilhas para baixar.
 */

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const DIA = 86_400_000;
/** Quantos dias antes do vencimento a conta entra em "a cobrar". */
export const DIAS_PARA_COBRAR = 5;
/** Sem pedidos há quantos dias a loja conta como parada. */
export const DIAS_PARADA = 7;

export type Cobranca = { account: AdminSubscriptionAccount; motivo: string; quando: string; mensagem: string };

const nomeDa = (account: AdminSubscriptionAccount) => account.businessName || account.name;
const primeiroNome = (account: AdminSubscriptionAccount) => (account.name ?? '').trim().split(/\s+/)[0];

/**
 * Contas para chamar agora: teste grátis acabando, plano sem renovação automática vencendo (Pix ou ativado à mão)
 * e quem venceu ou terminou o teste há até 7 dias. O cartão que renova sozinho fica de fora.
 */
export function contasACobrar(accounts: AdminSubscriptionAccount[], now = Date.now()): Cobranca[] {
  const lista: (Cobranca & { ordem: number })[] = [];
  const dentro = (iso: string | undefined, de: number, ate: number) =>
    Boolean(iso) && Date.parse(iso!) >= de && Date.parse(iso!) <= ate;
  for (const account of accounts) {
    const ola = primeiroNome(account)
      ? `Olá, ${primeiroNome(account)}! Aqui é do Delivery das Quebradas.`
      : 'Olá! Aqui é do Delivery das Quebradas.';
    if (account.situation === 'trial' && dentro(account.trialEndsAt, now, now + DIAS_PARA_COBRAR * DIA))
      lista.push({
        account,
        motivo: 'Teste grátis acaba',
        quando: account.trialEndsAt!,
        ordem: Date.parse(account.trialEndsAt!),
        mensagem: `${ola} O teste grátis da ${nomeDa(account)} acaba em ${day(account.trialEndsAt!)}. Quer ajuda para escolher o plano e continuar recebendo pedidos?`
      });
    else if (
      (account.situation === 'manual' || (account.situation === 'active' && account.billing !== 'card')) &&
      dentro(account.endsAt, now, now + DIAS_PARA_COBRAR * DIA)
    )
      lista.push({
        account,
        motivo: account.situation === 'manual' ? 'Plano ativado à mão vence' : 'Plano vence',
        quando: account.endsAt!,
        ordem: Date.parse(account.endsAt!),
        mensagem: `${ola} O plano ${account.planId ? PLAN_NAMES[account.planId] : ''} da ${nomeDa(account)} vence em ${day(account.endsAt!)}. É só tocar em "Pagar agora" na tela de Planos para renovar.`
      });
    else if (account.situation === 'inactive') {
      const quando = account.reason === 'trial_ended' ? account.trialEndsAt : account.endsAt;
      if ((account.reason === 'trial_ended' || account.reason === 'expired') && dentro(quando, now - 7 * DIA, now))
        lista.push({
          account,
          motivo: account.reason === 'trial_ended' ? 'Teste acabou sem assinar' : 'Plano venceu',
          quando: quando!,
          ordem: Date.parse(quando!),
          mensagem: `${ola} ${account.reason === 'trial_ended' ? 'O teste grátis' : 'O plano'} da ${nomeDa(account)} acabou em ${day(quando!)} e os pedidos novos ficaram pausados. Quer que eu te ajude a voltar?`
        });
    }
  }
  return lista.sort((a, b) => a.ordem - b.ordem).map(({ ordem: _ordem, ...item }) => item);
}

const linkWhatsapp = (phone: string, texto: string) => `https://wa.me/${phone}?text=${encodeURIComponent(texto)}`;

/** Lista "a cobrar", com o botão que abre a conversa no WhatsApp com a mensagem pronta. */
export function ACobrar({ data }: { data: AdminSubscriptions }) {
  const lista = contasACobrar(data.accounts);
  return (
    <section className="adm-bloco adm-cobrar" aria-labelledby="adm-cobrar-titulo">
      <header>
        <h2 id="adm-cobrar-titulo">A cobrar</h2>
        <p>
          Testes e planos que vencem nos próximos {DIAS_PARA_COBRAR} dias, e quem venceu há até 7 dias. O cartão que
          renova sozinho não aparece.
        </p>
      </header>
      {lista.length === 0 ? (
        <p className="admin-empty">Ninguém para cobrar agora.</p>
      ) : (
        <ul className="adm-cobrar-lista">
          {lista.map((item) => (
            <li key={`${item.account.id}-${item.motivo}`}>
              <span>
                <strong>{nomeDa(item.account)}</strong>
                <small>
                  {item.motivo} em {day(item.quando)} · {item.account.name}
                </small>
              </span>
              {item.account.phone ? (
                <a
                  className="adm-whatsapp"
                  href={linkWhatsapp(item.account.phone, item.mensagem)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Chamar no WhatsApp
                </a>
              ) : (
                <small className="adm-sem-whatsapp">Sem WhatsApp cadastrado</small>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const MESES = [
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
const nomeDoMes = (month: string) => {
  const nome = MESES[Number(month.slice(5, 7)) - 1] ?? month;
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

/** Conversão do mês passado e deste mês: contas novas, testes que viraram pagantes, primeiros pagamentos e perdas. */
export function Conversao({ funnel }: { funnel: AdminFunnel[] }) {
  return (
    <section className="adm-bloco adm-conversao" aria-labelledby="adm-conversao-titulo">
      <header>
        <h2 id="adm-conversao-titulo">Conversão e cancelamentos</h2>
        <p>Quantos testes viraram pagantes e quantas contas pagas deixaram de pagar.</p>
      </header>
      <div className="adm-conversao-meses">
        {funnel.map((mes, indice) => (
          <dl key={mes.month}>
            <dt>
              {nomeDoMes(mes.month)}
              {indice === funnel.length - 1 ? ' (até agora)' : ''}
            </dt>
            <div>
              <dd>{mes.newAccounts}</dd>
              <span>Contas novas</span>
            </div>
            <div>
              <dd>
                {mes.trialsConverted} de {mes.trialsEnded}
              </dd>
              <span>
                Testes que acabaram e pagaram
                {mes.trialsEnded > 0 ? ` (${Math.round((mes.trialsConverted / mes.trialsEnded) * 100)}%)` : ''}
              </span>
            </div>
            <div>
              <dd>{mes.firstPayments}</dd>
              <span>Primeiros pagamentos</span>
            </div>
            <div className={mes.lost ? 'is-perda' : undefined}>
              <dd>{mes.lost}</dd>
              <span>Pararam de pagar</span>
            </div>
          </dl>
        ))}
      </div>
    </section>
  );
}

/** Há quantos dias a loja não recebe pedido (null: nunca recebeu). */
export const diasSemPedido = (account: AdminSubscriptionAccount, now = Date.now()) =>
  account.lastOrderAt ? Math.floor((now - Date.parse(account.lastOrderAt)) / DIA) : null;

/** Lojas em uso (pagas, ativadas à mão ou em teste) sem pedido há 7 dias ou mais: risco de cancelar. */
export function LojasParadas({ data }: { data: AdminSubscriptions }) {
  const lista = data.accounts
    .filter((account) => account.situation !== 'inactive')
    .map((account) => ({ account, dias: diasSemPedido(account) }))
    .filter((item) => item.dias === null || item.dias >= DIAS_PARADA)
    .sort((a, b) => (b.dias ?? Infinity) - (a.dias ?? Infinity));
  return (
    <section className="adm-bloco adm-paradas" aria-labelledby="adm-paradas-titulo">
      <header>
        <h2 id="adm-paradas-titulo">Lojas paradas</h2>
        <p>Contas em uso sem nenhum pedido há {DIAS_PARADA} dias ou mais. Vale chamar antes que desistam do sistema.</p>
      </header>
      {lista.length === 0 ? (
        <p className="admin-empty">Todas as lojas em uso receberam pedido nos últimos {DIAS_PARADA} dias.</p>
      ) : (
        <ul className="adm-cobrar-lista">
          {lista.map(({ account, dias }) => (
            <li key={account.id}>
              <span>
                <strong>{nomeDa(account)}</strong>
                <small>
                  {dias === null ? 'Nunca recebeu pedido' : `Sem pedidos há ${dias} dias`} · {account.name}
                </small>
              </span>
              {account.phone ? (
                <a
                  className="adm-whatsapp"
                  href={linkWhatsapp(
                    account.phone,
                    `${primeiroNome(account) ? `Olá, ${primeiroNome(account)}!` : 'Olá!'} Aqui é do Delivery das Quebradas. Vi que a ${nomeDa(account)} não recebeu pedidos pelo sistema nos últimos dias. Posso te ajudar com alguma coisa?`
                  )}
                  target="_blank"
                  rel="noreferrer"
                >
                  Chamar no WhatsApp
                </a>
              ) : (
                <small className="adm-sem-whatsapp">Sem WhatsApp cadastrado</small>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const CATEGORIAS: AdminCategoryId[] = ['traffic_management', 'essential', 'crm', 'crm_ai', 'meta_pixel'];

/**
 * Recebimentos fora do sistema (tráfego pago, dinheiro, transferência): entram na receita do mês em que chegaram,
 * para o lucro real ficar completo.
 */
export function RecebimentosFora({ data, onMudou }: { data: AdminSubscriptions; onMudou: () => void }) {
  const [descricao, setDescricao] = useState('');
  const [categoria, setCategoria] = useState<AdminCategoryId>('traffic_management');
  const [valor, setValor] = useState('');
  const [dia, setDia] = useState(() => localDay(new Date()));
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [itens, setItens] = useState<AdminExternalIncome[]>(data.externalIncome ?? []);

  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    const amountBrl = parseBrl(valor);
    if (!descricao.trim() || !(amountBrl > 0)) return setAviso('Informe a descrição e o valor recebido.');
    setSalvando(true);
    setAviso('');
    try {
      const { item } = await api.addExternalIncome({
        receivedOn: dia,
        description: descricao.trim(),
        category: categoria,
        amountBrl
      });
      setItens((atual) => [item, ...atual].sort((a, b) => b.receivedOn.localeCompare(a.receivedOn)));
      setDescricao('');
      setValor('');
      setAviso('Recebimento lançado.');
      onMudou();
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível lançar.');
    } finally {
      setSalvando(false);
    }
  };

  const apagar = async (item: AdminExternalIncome) => {
    if (!window.confirm(`Apagar "${item.description}" (${brl(item.amountBrl)})?`)) return;
    try {
      await api.deleteExternalIncome(item.id);
      setItens((atual) => atual.filter((atualItem) => atualItem.id !== item.id));
      onMudou();
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível apagar.');
    }
  };

  return (
    <form className="adm-custos adm-fora" onSubmit={salvar} aria-labelledby="adm-fora-titulo">
      <h2 id="adm-fora-titulo">Recebimentos fora do sistema</h2>
      <p>Tráfego pago, dinheiro ou transferência: entram na receita do mês em que chegaram.</p>
      <div className="adm-fora-campos">
        <label>
          <span>Descrição</span>
          <input
            value={descricao}
            maxLength={80}
            onChange={(event) => setDescricao(event.target.value)}
            placeholder="Ex.: Tráfego da Pizzaria Bella"
          />
        </label>
        <label>
          <span>Categoria</span>
          <select value={categoria} onChange={(event) => setCategoria(event.target.value as AdminCategoryId)}>
            {CATEGORIAS.map((id) => (
              <option key={id} value={id}>
                {PLAN_NAMES[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Valor</span>
          <input
            value={valor}
            inputMode="decimal"
            onChange={(event) => setValor(event.target.value)}
            placeholder="R$ 0,00"
          />
        </label>
        <label>
          <span>Dia</span>
          <input type="date" value={dia} max={localDay(new Date())} onChange={(event) => setDia(event.target.value)} />
        </label>
      </div>
      <div className="adm-custos-acoes">
        <button type="submit" className="primary" disabled={salvando}>
          {salvando ? 'Lançando…' : 'Lançar recebimento'}
        </button>
        {aviso && <span role="status">{aviso}</span>}
      </div>
      {itens.length > 0 && (
        <ul className="adm-fora-lista">
          {itens.map((item) => (
            <li key={item.id}>
              <span>
                <strong>{item.description}</strong>
                <small>
                  {day(`${item.receivedOn}T15:00:00.000Z`)} · {PLAN_NAMES[item.category]}
                </small>
              </span>
              <b>{brl(item.amountBrl)}</b>
              <button type="button" aria-label={`Apagar ${item.description}`} onClick={() => void apagar(item)}>
                Apagar
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

/* ---------- planilhas ---------- */

const numero = (value: number) => value.toFixed(2).replace('.', ',');
/**
 * Célula da planilha. Texto que começa com = + - @ (ou tab) vira fórmula no Excel: o nome da loja é o lojista quem
 * escreve, então ganha um apóstrofo na frente e fica só texto.
 */
export const celula = (value: string | number) => {
  const text = typeof value === 'number' ? numero(value) : /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Baixa uma planilha CSV que o Excel abre em português (ponto e vírgula, vírgula nos centavos, acentos). */
export function baixarCsv(nome: string, linhas: (string | number)[][]) {
  const texto = `﻿${linhas.map((linha) => linha.map(celula).join(';')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const SITUACAO_CSV: Record<AdminSubscriptionAccount['situation'], string> = {
  active: 'Paga',
  manual: 'Ativada à mão',
  trial: 'Teste grátis',
  inactive: 'Inativa'
};
