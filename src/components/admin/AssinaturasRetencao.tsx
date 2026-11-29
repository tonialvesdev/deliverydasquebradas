import { useEffect, useState, type FormEvent } from 'react';
import { PLAN_NAMES } from '../../config/planos';
import {
  api,
  type AdminPlanCoupon,
  type AdminSubscriptionAccount,
  type AdminSubscriptions
} from '../../services/api/client';

/**
 * Retenção no painel de Assinaturas: a implantação de cada loja (quem travou no começo), o valor por cliente,
 * os cupons de desconto dos planos e a pesquisa de satisfação dos lojistas.
 */

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const nomeDa = (account: AdminSubscriptionAccount) => account.businessName || account.name;

const ETAPAS: { id: keyof NonNullable<AdminSubscriptionAccount['setup']>; label: string }[] = [
  { id: 'menu', label: 'Cardápio' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'delivery', label: 'Entrega' },
  { id: 'firstOrder', label: '1º pedido' }
];

/** Lojas em uso que ainda não completaram a implantação: é no começo que mais se perde cliente. */
export function Implantacao({ data }: { data: AdminSubscriptions }) {
  const lista = data.accounts
    .filter((account) => account.situation !== 'inactive' && account.setup)
    .map((account) => ({ account, feitas: ETAPAS.filter((etapa) => account.setup![etapa.id]).length }))
    .filter((item) => item.feitas < ETAPAS.length)
    .sort((a, b) => a.feitas - b.feitas);
  return (
    <section className="adm-bloco" aria-labelledby="adm-implantacao-titulo">
      <header>
        <h2 id="adm-implantacao-titulo">Implantação</h2>
        <p>
          Lojas em uso que ainda não configuraram tudo para vender: cardápio, WhatsApp, área de entrega e o 1º pedido.
        </p>
      </header>
      {lista.length === 0 ? (
        <p className="admin-empty">Todas as lojas em uso completaram a implantação.</p>
      ) : (
        <ul className="adm-cobrar-lista">
          {lista.map(({ account, feitas }) => (
            <li key={account.id}>
              <span>
                <strong>{nomeDa(account)}</strong>
                <small>
                  {feitas} de {ETAPAS.length} etapas · {account.name}
                </small>
              </span>
              <span className="adm-etapas" aria-label={`Implantação de ${nomeDa(account)}`}>
                {ETAPAS.map((etapa) => (
                  <i key={etapa.id} className={account.setup![etapa.id] ? 'is-feita' : undefined}>
                    {account.setup![etapa.id] ? '✓' : '✗'} {etapa.label}
                  </i>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const MES = 30.44 * 86_400_000;

/** Quanto cada cliente já pagou e há quantos meses paga: mostra quanto vale trazer uma loja nova. */
export function ValorPorCliente({ data }: { data: AdminSubscriptions }) {
  const pagantes = data.accounts
    .filter((account) => (account.paidTotalBrl ?? 0) > 0 && account.firstPaidAt)
    .map((account) => ({
      account,
      meses: Math.max(1, Math.round((Date.now() - Date.parse(account.firstPaidAt!)) / MES))
    }))
    .sort((a, b) => (b.account.paidTotalBrl ?? 0) - (a.account.paidTotalBrl ?? 0));
  const total = pagantes.reduce((sum, item) => sum + (item.account.paidTotalBrl ?? 0), 0);
  const mediaValor = pagantes.length ? total / pagantes.length : 0;
  const mediaMeses = pagantes.length ? pagantes.reduce((sum, item) => sum + item.meses, 0) / pagantes.length : 0;
  return (
    <section className="adm-bloco" aria-labelledby="adm-valor-titulo">
      <header>
        <h2 id="adm-valor-titulo">Valor por cliente</h2>
        <p>
          Quanto cada loja já pagou pelo sistema. Use a média para saber quanto vale gastar em anúncio para trazer uma
          loja nova.
        </p>
      </header>
      {pagantes.length === 0 ? (
        <p className="admin-empty">Nenhuma loja pagou pelo sistema ainda.</p>
      ) : (
        <>
          <div className="adm-conversao-meses">
            <dl>
              <div>
                <dd>{brl(mediaValor)}</dd>
                <span>Média paga por cliente</span>
              </div>
              <div>
                <dd>{mediaMeses.toFixed(1).replace('.', ',')}</dd>
                <span>Meses como cliente, em média</span>
              </div>
              <div>
                <dd>{pagantes.length}</dd>
                <span>Lojas que já pagaram</span>
              </div>
              <div>
                <dd>{brl(total)}</dd>
                <span>Recebido pelo sistema, desde o começo</span>
              </div>
            </dl>
          </div>
          <ul className="adm-cobrar-lista">
            {pagantes.slice(0, 10).map(({ account, meses }) => (
              <li key={account.id}>
                <span>
                  <strong>{nomeDa(account)}</strong>
                  <small>
                    Cliente desde {day(account.firstPaidAt!)} · {meses} {meses === 1 ? 'mês' : 'meses'}
                  </small>
                </span>
                <b>{brl(account.paidTotalBrl ?? 0)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

const PLANOS: AdminPlanCoupon['plans'] = ['essential', 'crm', 'crm_ai', 'meta_pixel'];

/** Cupons de desconto dos planos: criar, ver quantas vezes foi usado e pausar. */
export function CuponsPlanos() {
  const [cupons, setCupons] = useState<AdminPlanCoupon[] | null>(null);
  const [codigo, setCodigo] = useState('');
  const [desconto, setDesconto] = useState('50');
  const [planos, setPlanos] = useState<AdminPlanCoupon['plans']>([]);
  const [primeiro, setPrimeiro] = useState(true);
  const [limite, setLimite] = useState('');
  const [validade, setValidade] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api
      .adminPlanCoupons()
      .then(({ coupons }) => setCupons(coupons))
      .catch(() => setCupons([]));
  }, []);

  const criar = async (event: FormEvent) => {
    event.preventDefault();
    setSalvando(true);
    setAviso('');
    try {
      const { coupon } = await api.createPlanCoupon({
        code: codigo,
        percentOff: Number(desconto),
        plans: planos,
        firstPaymentOnly: primeiro,
        maxUses: limite ? Number(limite) : undefined,
        expiresOn: validade || undefined
      });
      setCupons((atual) => [coupon, ...(atual ?? [])]);
      setCodigo('');
      setLimite('');
      setValidade('');
      setAviso(`Cupom ${coupon.code} criado.`);
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível criar o cupom.');
    } finally {
      setSalvando(false);
    }
  };

  const alternar = async (cupom: AdminPlanCoupon) => {
    try {
      const { coupon } = await api.setPlanCouponActive(cupom.id, !cupom.active);
      setCupons((atual) => (atual ?? []).map((item) => (item.id === coupon.id ? coupon : item)));
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível mudar o cupom.');
    }
  };

  return (
    <form className="adm-custos adm-cupons" onSubmit={criar} aria-labelledby="adm-cupons-titulo">
      <h2 id="adm-cupons-titulo">Cupons dos planos</h2>
      <p>O lojista digita o cupom ao pagar o Pix do plano. No cartão vale o preço cheio.</p>
      <div className="adm-fora-campos">
        <label>
          <span>Código</span>
          <input
            value={codigo}
            maxLength={24}
            onChange={(event) => setCodigo(event.target.value.toUpperCase())}
            placeholder="Ex.: BEMVINDO50"
          />
        </label>
        <label>
          <span>Desconto (%)</span>
          <input value={desconto} inputMode="numeric" onChange={(event) => setDesconto(event.target.value)} />
        </label>
        <label>
          <span>Limite de usos</span>
          <input
            value={limite}
            inputMode="numeric"
            onChange={(event) => setLimite(event.target.value)}
            placeholder="Sem limite"
          />
        </label>
        <label>
          <span>Vale até</span>
          <input type="date" value={validade} onChange={(event) => setValidade(event.target.value)} />
        </label>
      </div>
      <fieldset className="adm-cupom-planos">
        <legend>Planos (nenhum marcado: todos)</legend>
        {PLANOS.map((id) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={planos.includes(id)}
              onChange={(event) =>
                setPlanos((atual) => (event.target.checked ? [...atual, id] : atual.filter((item) => item !== id)))
              }
            />
            {PLAN_NAMES[id]}
          </label>
        ))}
        <label>
          <input type="checkbox" checked={primeiro} onChange={(event) => setPrimeiro(event.target.checked)} />
          Só no primeiro pagamento da conta
        </label>
      </fieldset>
      <div className="adm-custos-acoes">
        <button type="submit" className="primary" disabled={salvando || codigo.trim().length < 3}>
          {salvando ? 'Criando…' : 'Criar cupom'}
        </button>
        {aviso && <span role="status">{aviso}</span>}
      </div>
      {cupons && cupons.length > 0 && (
        <ul className="adm-fora-lista">
          {cupons.map((cupom) => (
            <li key={cupom.id} className={cupom.active ? undefined : 'is-pausado'}>
              <span>
                <strong>
                  {cupom.code} · {cupom.percentOff}%
                </strong>
                <small>
                  {cupom.plans.length ? cupom.plans.map((id) => PLAN_NAMES[id]).join(', ') : 'Todos os planos'}
                  {cupom.firstPaymentOnly ? ' · só no 1º pagamento' : ''}
                  {cupom.expiresOn ? ` · até ${day(`${cupom.expiresOn}T15:00:00.000Z`)}` : ''} · usado {cupom.uses}
                  {cupom.maxUses ? ` de ${cupom.maxUses}` : ''} {cupom.uses === 1 ? 'vez' : 'vezes'}
                  {cupom.active ? '' : ' · pausado'}
                </small>
              </span>
              <button type="button" onClick={() => void alternar(cupom)}>
                {cupom.active ? 'Pausar' : 'Reativar'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

type Nps = Awaited<ReturnType<typeof api.adminNps>>;

/** Pesquisa de satisfação: o NPS (quem indicaria menos quem não indicaria) e os comentários dos lojistas. */
export function Satisfacao() {
  const [dados, setDados] = useState<Nps | null>(null);
  useEffect(() => {
    api
      .adminNps()
      .then(setDados)
      .catch(() => setDados(null));
  }, []);
  if (!dados) return null;
  return (
    <section className="adm-bloco" aria-labelledby="adm-nps-titulo">
      <header>
        <h2 id="adm-nps-titulo">Satisfação dos lojistas</h2>
        <p>
          Nota de 0 a 10 que o lojista dá no painel depois de 30 dias de uso. NPS: % de quem dá 9 ou 10 menos % de quem
          dá 0 a 6.
        </p>
      </header>
      {dados.answers === 0 ? (
        <p className="admin-empty">Ainda sem respostas. A pesquisa aparece para as lojas com 30 dias de conta.</p>
      ) : (
        <>
          <div className="adm-conversao-meses">
            <dl>
              <div className={dados.nps !== null && dados.nps < 0 ? 'is-perda' : undefined}>
                <dd>{dados.nps}</dd>
                <span>NPS</span>
              </div>
              <div>
                <dd>{dados.promoters}</dd>
                <span>Indicariam (9 e 10)</span>
              </div>
              <div>
                <dd>{dados.passives}</dd>
                <span>Neutros (7 e 8)</span>
              </div>
              <div className={dados.detractors ? 'is-perda' : undefined}>
                <dd>{dados.detractors}</dd>
                <span>Não indicariam (0 a 6)</span>
              </div>
            </dl>
          </div>
          <ul className="adm-cobrar-lista">
            {dados.responses.map((item) => (
              <li key={item.id}>
                <span>
                  <strong>
                    {item.businessName} · nota {item.score}
                  </strong>
                  <small>
                    {day(item.createdAt)}
                    {item.comment ? ` · “${item.comment}”` : ''}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
