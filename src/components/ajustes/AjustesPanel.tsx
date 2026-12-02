import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api/client';
import type { AccessSummary, Business } from '../../types';
import { lazyNamed } from '../../utils/lazyNamed';
import { prepTimesProblem } from '../gestor/GestorAjustes';
import { DEFAULT_PREP_TIMES, type PrepTimes } from '../pdv/types';

const ScheduledPanel = lazyNamed(() => import('../pedidos/ScheduledPanel'), 'ScheduledPanel');
const PrinterPanel = lazyNamed(() => import('../configuracoes/PrinterPanel'), 'PrinterPanel');
const PrintQueuePanel = lazyNamed(() => import('../pedidos/PrintQueuePanel'), 'PrintQueuePanel');
const DeliveryAreasPanel = lazyNamed(() => import('../configuracoes/DeliveryAreasPanel'), 'DeliveryAreasPanel');
const IfoodPanel = lazyNamed(() => import('../integracoes/IfoodPanel'), 'IfoodPanel');

type Aba = 'pedidos' | 'agendamento' | 'impressora' | 'fila' | 'entrega' | 'ifood';

const ABAS: { id: Aba; label: string }[] = [
  { id: 'pedidos', label: 'Aceite e preparo' },
  { id: 'agendamento', label: 'Agendamento' },
  { id: 'impressora', label: 'Impressora' },
  { id: 'fila', label: 'Fila de impressão' },
  { id: 'entrega', label: 'Áreas de entrega' },
  { id: 'ifood', label: 'iFood' }
];

const CAMPOS: { key: keyof PrepTimes; label: string }[] = [
  { key: 'counterMin', label: 'Balcão e mesa · mínimo' },
  { key: 'counterMax', label: 'Balcão e mesa · máximo' },
  { key: 'deliveryMin', label: 'Entrega · mínimo' },
  { key: 'deliveryMax', label: 'Entrega · máximo' }
];

/** Aceite automático e tempo de preparo da loja (os mesmos do gestor de pedidos). */
function AceiteEPreparo() {
  const [aceite, setAceite] = useState<boolean | null>(null);
  const [tempos, setTempos] = useState<PrepTimes>(DEFAULT_PREP_TIMES);
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => {
        setAceite(Boolean(settings.autoAcceptOrders));
        if (settings.prepTimes) setTempos(settings.prepTimes);
      })
      .catch(() => setAviso('Não foi possível carregar os ajustes. Confira a internet.'));
  }, []);

  const mudarAceite = async (valor: boolean) => {
    setAceite(valor);
    try {
      await api.saveStorefrontSettings({ autoAcceptOrders: valor });
      setAviso(valor ? 'Aceite automático ligado.' : 'Aceite automático desligado.');
    } catch {
      setAceite(!valor);
      setAviso('Não foi possível salvar. Tente de novo.');
    }
  };
  const salvarTempos = async () => {
    const problema = prepTimesProblem(tempos);
    if (problema) return setAviso(problema);
    setSalvando(true);
    try {
      await api.saveStorefrontSettings({ prepTimes: tempos });
      setAviso('Tempos de preparo salvos.');
    } catch {
      setAviso('Não foi possível salvar. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="ajustes-grupo">
      <section className="ajustes-linha">
        <div>
          <h2>Aceite automático</h2>
          <p>Os pedidos novos entram direto em preparo e a comanda sai sozinha.</p>
        </div>
        <button
          type="button"
          role="switch"
          className={`interruptor${aceite ? ' is-on' : ''}`}
          aria-checked={Boolean(aceite)}
          aria-label="Aceite automático"
          disabled={aceite === null}
          onClick={() => void mudarAceite(!aceite)}
        >
          <i />
        </button>
      </section>
      <section className="ajustes-linha is-coluna">
        <div>
          <h2>Tempo de preparo</h2>
          <p>Em minutos. O cliente vê o prazo na vitrine e o gestor conta o atraso por ele.</p>
        </div>
        <div className="ajustes-tempos">
          {CAMPOS.map((campo) => (
            <label key={campo.key} className="campo">
              <span>{campo.label}</span>
              <input
                type="number"
                min={5}
                max={180}
                value={tempos[campo.key]}
                onChange={(event) => setTempos((atual) => ({ ...atual, [campo.key]: Number(event.target.value) }))}
              />
            </label>
          ))}
        </div>
        <button type="button" className="botao-principal" disabled={salvando} onClick={() => void salvarTempos()}>
          {salvando ? 'Salvando…' : 'Salvar tempos'}
        </button>
      </section>
      {aviso && (
        <p className="tela-nota" role="status">
          {aviso}
        </p>
      )}
    </div>
  );
}

/**
 * Ajustes da loja numa página só, com abas: aceite e preparo, agendamento, impressora e fila, áreas de entrega e
 * iFood. A aba aberta fica no endereço (?aba=), para voltar direto a ela.
 */
export function AjustesPanel({
  business,
  access,
  onBack
}: {
  business: Business;
  access: AccessSummary;
  onBack: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('aba') as Aba | null;
  const aba: Aba = ABAS.some((item) => item.id === pedida) ? pedida! : 'pedidos';
  const abrir = (id: Aba) => {
    const proximo = new URLSearchParams(params);
    proximo.set('aba', id);
    setParams(proximo, { replace: true });
  };
  const local = [business.city, business.state].filter(Boolean).join(' · ');

  return (
    <section className="tela ajustes">
      <header className="tela-cabecalho">
        <div>
          <h1>Ajustes</h1>
          <p>O que a loja configura uma vez e muda pouco.</p>
        </div>
      </header>
      <nav className="abas" role="tablist" aria-label="Ajustes">
        {ABAS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={aba === item.id}
            className={aba === item.id ? 'is-ativa' : ''}
            onClick={() => abrir(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="ajustes-conteudo" role="tabpanel">
        {aba === 'pedidos' && <AceiteEPreparo />}
        {aba === 'agendamento' && <ScheduledPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />}
        {aba === 'impressora' && (
          <PrinterPanel businessId={business.id} businessName={business.name} phone={business.whatsapp} />
        )}
        {aba === 'fila' && <PrintQueuePanel onBack={onBack} />}
        {aba === 'entrega' && <DeliveryAreasPanel businessId={business.id} location={local} />}
        {aba === 'ifood' && <IfoodPanel businessId={business.id} onBack={onBack} embedded />}
      </div>
    </section>
  );
}
