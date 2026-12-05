import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { noAppNativo, SERVIDOR } from '../appNativo';
import { NavLink, Route, Routes } from 'react-router-dom';
import {
  BOTAO_DA_ETAPA,
  emReais,
  NOME_ETAPA,
  OFERTA_SEGUNDOS,
  diaEmSaoPaulo,
  ESPERA_CLIENTE_AUSENTE_MS,
  type EtapaEntrega
} from '../../utils/despachoRede';
import {
  api,
  tokenDaSessao,
  type Corrida,
  type EntregaNaTela,
  type OfertaNaTela,
  type Situacao,
  type Trabalho
} from './api';
import { documentosVencendo, type VencimentoDoDocumento } from '../../utils/redeEntregadores';
import './trabalho.css';
import { fotoParaEnvio } from './foto';
import { eNoite, type Clima, type PreferenciaDeTema } from '../../utils/climaDoEntregador';
import { ConversasDaEntrega } from './Conversas';
import { LerCheckin } from './LerCheckin';
import { falar, lerPreferencias, ofertaEmRepeticao, salvarPreferencias, tocar } from './sons';

const MapaDoEntregador = lazy(() => import('./MapaDoEntregador'));

/**
 * App do entregador aprovado: abas embaixo (Início, Ganhos, Corridas, Conta). No Início ele fica online, recebe a
 * oferta (20 s para responder) e faz a entrega passo a passo. A posição só é enviada online ou com entrega.
 */

const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo.');
const km = (valor: number) => `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const plural = (entregas: number) => `${entregas} ${entregas === 1 ? 'entrega' : 'entregas'}`;
const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Rota no app de mapas do celular (Google Maps ou Waze, o que o entregador escolher). */
const linkDoMapa = (destino: { latitude?: number; longitude?: number; endereco?: string }) =>
  destino.latitude !== undefined && destino.longitude !== undefined
    ? `https://www.google.com/maps/dir/?api=1&destination=${destino.latitude},${destino.longitude}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destino.endereco ?? '')}`;
const linkDoWhatsapp = (telefone: string) =>
  `https://wa.me/55${telefone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')}`;

/** Situação da permissão de localização sem abrir a pergunta (onde o navegador permite consultar). */
async function permissaoDeLocal(): Promise<PermissionState | 'desconhecida'> {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch {
    return 'desconhecida';
  }
}

/** No app Android a consulta acima pode não existir: lembra que a pessoa já liberou neste aparelho. */
const localJaLiberada = () => {
  try {
    return window.localStorage.getItem('ddq_local_liberada') === '1';
  } catch {
    return false;
  }
};
const marcarLocalLiberada = () => {
  try {
    window.localStorage.setItem('ddq_local_liberada', '1');
  } catch {
    /* sem armazenamento: pergunta de novo na próxima vez */
  }
};

type EstadoDaPosicao = 'desligada' | 'buscando' | 'ok' | 'negada' | 'indisponivel';

type PluginDeRastreio = {
  pedirPermissao: () => Promise<{ permitido: boolean; estado: string }>;
  posicao: () => Promise<{ latitude: number; longitude: number; precisao: number }>;
  iniciar: (dados: { url: string; token: string }) => Promise<{ ativo: boolean }>;
  parar: () => Promise<void>;
};
/** Serviço nativo do app Android (localização com o app fechado). No navegador não existe. */
const rastreioNativo = () => {
  const capacitor = (
    window as Window & {
      Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Rastreio?: PluginDeRastreio } };
    }
  ).Capacitor;
  const plugin = capacitor?.isNativePlatform?.() ? capacitor.Plugins?.Rastreio : undefined;
  // O app 1.3.0 tinha só iniciar/parar; sem o pedido nativo de permissão, segue pelo caminho do navegador.
  return typeof plugin?.pedirPermissao === 'function' ? plugin : undefined;
};
/** Desliga o serviço nativo (ficar offline ou sair do app). */
export const pararRastreioNativo = () =>
  void rastreioNativo()
    ?.parar()
    .catch(() => undefined);

/**
 * Posição enquanto `ligado` (online ou com entrega). No app Android, quem envia é o serviço nativo, que continua
 * com o app fechado (aviso fixo "Você está online"); no navegador, a página envia no máximo a cada 15 s. Nos dois,
 * a página observa o GPS para mostrar o mapa.
 */
function usePosicao(ligado: boolean) {
  const [estado, setEstado] = useState<EstadoDaPosicao>('desligada');
  const [ponto, setPonto] = useState<[number, number] | undefined>();
  const ultimoEnvio = useRef(0);
  const nativoAtivo = useRef(false);
  useEffect(() => {
    const nativo = rastreioNativo();
    if (!ligado) {
      setEstado('desligada');
      if (nativoAtivo.current) pararRastreioNativo();
      nativoAtivo.current = false;
      return;
    }
    if (nativo)
      void nativo
        .iniciar({
          url: `${noAppNativo ? SERVIDOR : window.location.origin}/api/rede/trabalho/posicao`,
          token: tokenDaSessao()
        })
        .then(() => {
          nativoAtivo.current = true;
        })
        .catch(() => {
          // Sem a permissão ainda: a página envia enquanto estiver aberta.
          nativoAtivo.current = false;
        });
    // App Android: o GPS é lido pelo próprio app (a página não recebe a permissão de forma confiável).
    if (nativo) {
      setEstado('buscando');
      let ativo = true;
      const ler = () =>
        nativo
          .posicao()
          .then((local) => {
            if (!ativo) return;
            setEstado('ok');
            setPonto([local.latitude, local.longitude]);
          })
          .catch(
            (erro: { code?: string }) => ativo && setEstado(erro?.code === 'sem-permissao' ? 'negada' : 'indisponivel')
          );
      void ler();
      const id = window.setInterval(ler, 10_000);
      return () => {
        ativo = false;
        window.clearInterval(id);
      };
    }
    if (!('geolocation' in navigator)) {
      setEstado('indisponivel');
      return;
    }
    setEstado('buscando');
    ultimoEnvio.current = 0;
    const id = navigator.geolocation.watchPosition(
      (posicao) => {
        setEstado('ok');
        setPonto([posicao.coords.latitude, posicao.coords.longitude]);
        if (nativoAtivo.current || Date.now() - ultimoEnvio.current < 15_000) return;
        ultimoEnvio.current = Date.now();
        void api
          .posicao(posicao.coords.latitude, posicao.coords.longitude, posicao.coords.accuracy)
          .catch(() => undefined);
      },
      (erro) => setEstado(erro.code === erro.PERMISSION_DENIED ? 'negada' : 'indisponivel'),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [ligado]);
  return { estado, ponto };
}

type PluginDePush = {
  createChannel: (canal: Record<string, unknown>) => Promise<void>;
  requestPermissions: () => Promise<{ receive: string }>;
  register: () => Promise<void>;
  addListener: (evento: string, aoReceber: (dados: { value?: string }) => void) => Promise<{ remove: () => void }>;
};

/**
 * No app Android (Capacitor), registra o celular para receber a oferta com o app fechado (Firebase). No navegador,
 * não faz nada: lá a oferta só chega com a página aberta.
 */
function usePushNoCelular() {
  useEffect(() => {
    const capacitor = (
      window as Window & {
        Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { PushNotifications?: PluginDePush } };
      }
    ).Capacitor;
    const push = capacitor?.isNativePlatform?.() ? capacitor.Plugins?.PushNotifications : undefined;
    if (!push) return;
    let ouvinte: { remove: () => void } | undefined;
    void (async () => {
      try {
        // Canal das ofertas: som e vibração, aparece por cima de tudo.
        await push.createChannel({
          id: 'ofertas',
          name: 'Ofertas de entrega',
          description: 'Avisa quando chega uma entrega para você aceitar.',
          importance: 5,
          visibility: 1,
          vibration: true
        });
        ouvinte = await push.addListener('registration', (dados) => {
          if (dados.value) void api.registrarPush(dados.value).catch(() => undefined);
        });
        if ((await push.requestPermissions()).receive === 'granted') await push.register();
      } catch {
        /* sem Firebase neste app: segue só com o app aberto */
      }
    })();
    return () => ouvinte?.remove();
  }, []);
}

function Icone({ nome }: { nome: 'inicio' | 'ganhos' | 'corridas' | 'conta' }) {
  const caminhos = {
    inicio: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
    ganhos: 'M4 7h16v12H4zM4 7l2-3h12l2 3M12 10.5v5M9.5 13h5',
    corridas: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h8M14 7h3l3 6v4M4 17V9h9v8',
    conta: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'
  };
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path
        d={caminhos[nome]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const NOME_CURTO_DOC: Partial<Record<VencimentoDoDocumento['tipo'], string>> = {
  cnh: 'CNH',
  crlv: 'Documento do veículo',
  antecedentes: 'Antecedentes'
};

const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');

/**
 * Topo no padrão do gestor: quem é, se está online ou em entrega e, em pílulas, o que pede atenção agora
 * (localização, mensagens novas). Só dados que o app já recebe.
 */
function Farol({
  nome,
  equipe,
  trabalho,
  posicao,
  vencimentos = []
}: {
  nome: string;
  equipe?: boolean;
  trabalho: Trabalho | null;
  posicao: EstadoDaPosicao;
  /** CNH, documento do veículo ou antecedentes vencendo (15 dias) ou vencidos. */
  vencimentos?: VencimentoDoDocumento[];
}) {
  const online = Boolean(trabalho?.online);
  const entrega = trabalho?.entrega;
  const status = entrega
    ? `Em entrega${entrega.numero ? ` · pedido #${entrega.numero}` : ''}`
    : online
      ? 'Online · procurando entregas'
      : 'Offline';
  const ativo = online || Boolean(entrega);
  const naoLidas = trabalho?.mensagensNaoLidas ?? 0;
  const sinais: { texto: string; tom: 'verde' | 'amarelo' | 'vermelho' | 'neutro' }[] = [];
  if (ativo && posicao === 'ok') sinais.push({ texto: 'Localização ativa', tom: 'verde' });
  if (ativo && posicao === 'buscando') sinais.push({ texto: 'Procurando o GPS…', tom: 'amarelo' });
  if (ativo && (posicao === 'negada' || posicao === 'indisponivel'))
    sinais.push({ texto: 'Sem localização', tom: 'vermelho' });
  if (naoLidas > 0)
    sinais.push({ texto: naoLidas === 1 ? '1 mensagem nova' : `${naoLidas} mensagens novas`, tom: 'amarelo' });
  for (const item of vencimentos)
    sinais.push({
      texto:
        item.situacao === 'vencido'
          ? `${NOME_CURTO_DOC[item.tipo]} vencido: troque em Conta`
          : `${NOME_CURTO_DOC[item.tipo]} vence ${item.validoAte.split('-').reverse().slice(0, 2).join('/')}`,
      tom: item.situacao === 'vencido' ? 'vermelho' : 'amarelo'
    });
  if (equipe) sinais.push({ texto: 'Conta da equipe', tom: 'neutro' });
  return (
    <header className="trb-farol">
      <div className="trb-farol-linha">
        <span className="trb-farol-avatar" aria-hidden="true">
          {iniciais(nome)}
        </span>
        <div className="trb-farol-quem">
          <b>{nome}</b>
          <small className={ativo ? 'is-ativo' : ''}>
            <i aria-hidden="true" />
            {status}
          </small>
        </div>
        <img className="trb-farol-marca" src="/entregador-96.png" alt="Entregador DDQ" width={40} height={40} />
      </div>
      {sinais.length > 0 && (
        <div className="trb-farol-sinais" role="status" aria-live="polite">
          {sinais.map((sinal) => (
            <span key={sinal.texto} className={`trb-sinal is-${sinal.tom}`}>
              {sinal.texto}
            </span>
          ))}
        </div>
      )}
    </header>
  );
}

function Abas() {
  const abas = [
    { para: '/', nome: 'Início', icone: 'inicio' },
    { para: '/ganhos', nome: 'Ganhos', icone: 'ganhos' },
    { para: '/corridas', nome: 'Corridas', icone: 'corridas' },
    { para: '/conta', nome: 'Conta', icone: 'conta' }
  ] as const;
  return (
    <nav className="trb-abas" aria-label="Seções do app">
      {abas.map((aba) => (
        <NavLink key={aba.para} to={aba.para} end className={({ isActive }) => (isActive ? 'is-ativa' : '')}>
          <Icone nome={aba.icone} />
          <span>{aba.nome}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/* ---------- oferta ---------- */

function TelaDaOferta({
  oferta,
  aoResponder
}: {
  oferta: OfertaNaTela;
  aoResponder: (aceitou: boolean) => Promise<void>;
}) {
  // Prazo pelo relógio do servidor: diferença entre a hora dele e a do celular.
  const desvio = useRef(Date.parse(oferta.agora) - Date.now());
  const fim = Date.parse(oferta.expiraEm);
  const [restante, setRestante] = useState(() => Math.max(0, fim - (Date.now() + desvio.current)));
  const [indo, setIndo] = useState<'aceitar' | 'recusar' | null>(null);
  // Som em repetição pelos 20 s da oferta; para ao responder ou quando a tela fecha.
  useEffect(() => ofertaEmRepeticao(fim - desvio.current), [fim]);
  useEffect(() => {
    const id = window.setInterval(() => setRestante(Math.max(0, fim - (Date.now() + desvio.current))), 200);
    return () => window.clearInterval(id);
  }, [fim]);
  const segundos = Math.ceil(restante / 1000);
  const fracao = Math.min(1, restante / (OFERTA_SEGUNDOS * 1000));
  const raio = 30;
  const volta = 2 * Math.PI * raio;
  const responder = async (aceitou: boolean) => {
    setIndo(aceitou ? 'aceitar' : 'recusar');
    try {
      await aoResponder(aceitou);
    } finally {
      setIndo(null);
    }
  };
  const [inteiro, centavos] = (oferta.repasseCentavos / 100).toFixed(2).split('.');
  return (
    <div
      className="trb-oferta"
      role="alertdialog"
      aria-labelledby="trb-oferta-titulo"
      aria-describedby="trb-oferta-valor"
    >
      <div className="trb-oferta-topo">
        <div>
          <p id="trb-oferta-titulo">Nova entrega</p>
          <strong>{oferta.loja}</strong>
        </div>
        <div className="trb-anel" aria-label={`${segundos} segundos para responder`}>
          <svg viewBox="0 0 72 72" width="72" height="72" aria-hidden="true">
            <circle cx="36" cy="36" r={raio} className="trb-anel-fundo" />
            <circle
              cx="36"
              cy="36"
              r={raio}
              className={`trb-anel-tempo${segundos <= 5 ? ' is-fim' : ''}`}
              strokeDasharray={volta}
              strokeDashoffset={volta * (1 - fracao)}
            />
          </svg>
          <span>{segundos}</span>
        </div>
      </div>
      <p className="trb-oferta-valor" id="trb-oferta-valor">
        <small>R$</small>
        {inteiro}
        <small>,{centavos}</small>
      </p>
      <p className="trb-oferta-sub">Você recebe por esta entrega</p>
      <ol className="trb-percurso">
        <li>
          <span>Até a loja</span>
          <b>{km(oferta.kmAteLoja)}</b>
        </li>
        <li>
          <span>Entrega em {oferta.bairroCliente || 'endereço do cliente'}</span>
          <b>{km(oferta.kmEntrega)}</b>
        </li>
      </ol>
      <p className="trb-oferta-nota">O endereço completo aparece depois que você aceitar.</p>
      <div className="trb-oferta-botoes">
        <button type="button" className="trb-recusar" onClick={() => void responder(false)} disabled={Boolean(indo)}>
          {indo === 'recusar' ? 'Recusando…' : 'Recusar'}
        </button>
        <button type="button" className="trb-aceitar" onClick={() => void responder(true)} disabled={Boolean(indo)}>
          {indo === 'aceitar' ? 'Aceitando…' : 'Aceitar'}
        </button>
      </div>
    </div>
  );
}

/* ---------- entrega em andamento ---------- */

const ORDEM: EtapaEntrega[] = ['indo_loja', 'na_loja', 'retirado', 'no_cliente', 'entregue'];

function TelaDaEntrega({
  entrega,
  ponto,
  naoLidas = 0,
  noite = false,
  clima = null,
  aoMudar,
  aoConcluir
}: {
  entrega: EntregaNaTela;
  noite?: boolean;
  clima?: Clima | null;
  /** Mensagens novas nas conversas desta entrega. */
  naoLidas?: number;
  ponto?: [number, number];
  aoMudar: () => Promise<void>;
  /** Última etapa feita: a tela de "Entrega concluída" com as moedas. */
  aoConcluir: (centavos: number, titulo?: string) => Promise<void>;
}) {
  const [codigo, setCodigo] = useState('');
  const [conversas, setConversas] = useState(false);
  const [checkinAberto, setCheckinAberto] = useState(false);
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);
  const naLoja = entrega.etapa === 'indo_loja' || entrega.etapa === 'na_loja';
  const pedeCodigo = entrega.etapa === 'no_cliente' && entrega.exigeCodigo;
  const destino = naLoja
    ? { ...entrega.loja, titulo: entrega.loja.nome }
    : {
        titulo: entrega.cliente?.nome ?? 'Cliente',
        endereco: entrega.cliente?.endereco ?? '',
        telefone: entrega.cliente?.telefone ?? '',
        latitude: entrega.cliente?.latitude,
        longitude: entrega.cliente?.longitude
      };
  const avancar = async (checkin?: string) => {
    // Loja com check-in por QR: "cheguei na loja" abre a leitura do QR antes de enviar.
    if (entrega.pedeCheckin && entrega.etapa === 'indo_loja' && !checkin) {
      setErro('');
      setCheckinAberto(true);
      return;
    }
    setErro('');
    setIndo(true);
    try {
      const resposta = await api.avancar(pedeCodigo ? codigo : undefined, checkin);
      setCheckinAberto(false);
      setCodigo('');
      if (!resposta.entrega) await aoConcluir(entrega.repasseCentavos);
      else await aoMudar();
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setIndo(false);
    }
  };
  const atual = ORDEM.indexOf(entrega.etapa);
  if (conversas)
    return (
      <ConversasDaEntrega
        pedido={entrega.pedido}
        nomeDoCliente={entrega.cliente?.nome.split(' ')[0]}
        nomeDaLoja={entrega.loja.nome}
        aoFechar={() => setConversas(false)}
      />
    );
  return (
    <>
      <div className="trb-entrega-mapa">
        <Suspense fallback={<div className="trb-mapa" />}>
          <MapaDoEntregador
            eu={ponto}
            noite={noite}
            clima={clima}
            destinos={
              destino.latitude !== undefined && destino.longitude !== undefined
                ? [{ ponto: [destino.latitude, destino.longitude], tipo: naLoja ? 'loja' : 'cliente' }]
                : []
            }
          />
        </Suspense>
      </div>
      <section className="ent-corpo trb-entrega">
        <button type="button" className="trb-abrir-conversas" onClick={() => setConversas(true)}>
          Conversas
          {naoLidas > 0 && <em>{naoLidas}</em>}
        </button>
        <div className="trb-entrega-cabeca">
          <span>
            Pedido {entrega.numero ? `#${entrega.numero}` : ''} · {emReais(entrega.repasseCentavos)}
          </span>
          <h2>{NOME_ETAPA[entrega.etapa]}</h2>
        </div>
        <ol className="trb-etapas" aria-label="Etapas da entrega">
          {['Retirar na loja', 'Levar ao cliente', 'Entregar'].map((nome, posicao) => {
            // Retirar termina em "retirado" (2), levar em "no_cliente" (3), entregar em "entregue" (4).
            const feito = atual >= posicao + 2;
            const agora = !feito && atual >= posicao + 1 - (posicao === 0 ? 1 : 0);
            return (
              <li key={nome} className={feito ? 'is-feito' : agora ? 'is-agora' : ''}>
                {nome}
              </li>
            );
          })}
        </ol>
        <div className="trb-destino">
          <small>{naLoja ? 'Retirar em' : 'Entregar para'}</small>
          <strong>{destino.titulo}</strong>
          <p>{destino.endereco || 'Endereço não informado: fale com a loja.'}</p>
          <div className="trb-destino-acoes">
            <a className="ent-botao is-secundario" href={linkDoMapa(destino)} target="_blank" rel="noopener">
              Abrir no mapa
            </a>
            {destino.telefone && (
              <a
                className="ent-botao is-secundario"
                href={linkDoWhatsapp(destino.telefone)}
                target="_blank"
                rel="noopener"
              >
                WhatsApp
              </a>
            )}
            {destino.telefone && (
              <a className="ent-botao is-secundario is-curto" href={`tel:${destino.telefone.replace(/\D/g, '')}`}>
                Ligar
              </a>
            )}
          </div>
        </div>
        <dl className="trb-detalhes">
          <div>
            <dt>Itens</dt>
            <dd>{entrega.itens}</dd>
          </div>
          <div>
            <dt>Pagamento</dt>
            <dd>
              {entrega.cobranca.pago ? (
                'Já pago pelo app: não cobre nada'
              ) : (
                <>
                  <b>
                    Cobrar {reais(entrega.cobranca.valor)} · {entrega.cobranca.forma}
                  </b>
                  {entrega.cobranca.trocoPara ? ` (troco para ${reais(entrega.cobranca.trocoPara)})` : ''}
                </>
              )}
            </dd>
          </div>
          {entrega.observacao && (
            <div>
              <dt>Observação</dt>
              <dd>{entrega.observacao}</dd>
            </div>
          )}
        </dl>
        {entrega.etapa === 'no_cliente' && (
          <ClienteAusente entrega={entrega} aoMudar={aoMudar} aoConcluir={aoConcluir} />
        )}
        {pedeCodigo && !entrega.ausente && (
          <label className="ent-campo trb-codigo">
            <span>Código de entrega (o cliente vê no acompanhamento do pedido)</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="0000"
            />
          </label>
        )}
        {erro && (
          <p className="ent-erro" role="alert">
            {erro}
          </p>
        )}
      </section>
      <footer className="ent-pe trb-pe">
        <button
          type="button"
          className="ent-botao"
          onClick={() => void avancar()}
          disabled={indo || (pedeCodigo && codigo.length !== 4)}
        >
          {indo ? 'Enviando…' : BOTAO_DA_ETAPA[entrega.etapa as Exclude<EtapaEntrega, 'entregue'>]}
        </button>
      </footer>
      {checkinAberto && (
        <LerCheckin
          nomeDaLoja={entrega.loja.nome}
          enviando={indo}
          erro={erro}
          aoConfirmar={(lido) => void avancar(lido)}
          aoFechar={() => {
            setCheckinAberto(false);
            setErro('');
          }}
        />
      )}
    </>
  );
}

/* ---------- cliente ausente ---------- */

/** Posição na hora da foto: pelo app Android (GPS nativo) ou pelo navegador. */
async function posicaoAgora(): Promise<{ latitude: number; longitude: number } | undefined> {
  const nativo = rastreioNativo();
  if (nativo) return nativo.posicao().catch(() => undefined);
  if (!('geolocation' in navigator)) return undefined;
  return new Promise((resolver) =>
    navigator.geolocation.getCurrentPosition(
      (local) => resolver({ latitude: local.coords.latitude, longitude: local.coords.longitude }),
      () => resolver(undefined),
      { enableHighAccuracy: true, timeout: 15_000 }
    )
  );
}

function ClienteAusente({
  entrega,
  aoMudar,
  aoConcluir
}: {
  entrega: EntregaNaTela;
  aoMudar: () => Promise<void>;
  aoConcluir: (centavos: number, titulo?: string) => Promise<void>;
}) {
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);
  const desvio = useRef(Date.parse(entrega.agora) - Date.now());
  const fim = entrega.ausente ? Date.parse(entrega.ausente.iniciadoEm) + ESPERA_CLIENTE_AUSENTE_MS : 0;
  const [resta, setResta] = useState(() => Math.max(0, fim - (Date.now() + desvio.current)));
  useEffect(() => {
    if (!fim) return;
    const id = window.setInterval(() => setResta(Math.max(0, fim - (Date.now() + desvio.current))), 1000);
    return () => window.clearInterval(id);
  }, [fim]);
  const comecar = async () => {
    setErro('');
    setIndo(true);
    try {
      await api.clienteNaoAtende();
      await aoMudar();
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setIndo(false);
    }
  };
  const enviarFoto = async (arquivo: File | undefined, recusou = false) => {
    if (!arquivo) return;
    setErro('');
    setIndo(true);
    try {
      const [imagem, local] = await Promise.all([fotoParaEnvio(arquivo), posicaoAgora()]);
      const resposta = recusou
        ? await api.fotoDoClienteRecusou(imagem, local?.latitude, local?.longitude)
        : await api.fotoDoClienteAusente(imagem, local?.latitude, local?.longitude);
      await aoConcluir(resposta.repasseCentavos, recusou ? 'Recusa registrada' : 'Cliente ausente registrado');
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setIndo(false);
    }
  };
  if (!entrega.ausente)
    return (
      <div className="trb-ausente">
        <button type="button" className="ent-botao is-secundario" onClick={() => void comecar()} disabled={indo}>
          Cliente não atende
        </button>
        {/* Recusou na porta: sem espera, a foto do local (com a posição) já encerra; a viagem é paga. */}
        <label className={`ent-botao is-secundario trb-foto ${indo ? 'is-travado' : ''}`}>
          {indo ? 'Enviando a foto…' : 'Cliente recusou o pedido'}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={indo}
            onChange={(evento) => void enviarFoto(evento.target.files?.[0], true)}
          />
        </label>
        {erro && <p className="ent-erro">{erro}</p>}
      </div>
    );
  const minutos = Math.floor(resta / 60_000);
  const segundos = Math.floor((resta % 60_000) / 1000);
  return (
    <div className="trb-ausente is-esperando">
      <div className="trb-relogio">
        <small>{resta > 0 ? 'Aguarde no endereço' : 'Tempo de espera cumprido'}</small>
        <b>
          {String(minutos).padStart(2, '0')}:{String(segundos).padStart(2, '0')}
        </b>
        <small>
          {resta > 0
            ? 'Enquanto isso, ligue e mande mensagem ao cliente.'
            : 'Tire a foto do local para encerrar. Você recebe a viagem.'}
        </small>
      </div>
      <label className={`ent-botao trb-foto ${resta > 0 || indo ? 'is-travado' : ''}`}>
        {indo ? 'Enviando a foto…' : 'Tirar foto do local e encerrar'}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={resta > 0 || indo}
          onChange={(evento) => void enviarFoto(evento.target.files?.[0])}
        />
      </label>
      <p className="trb-nota">
        A foto é tirada na hora, com a sua localização perto do endereço. O cliente vê a foto e pode contestar com um
        atendente.
      </p>
      {erro && (
        <p className="ent-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}

/* ---------- início ---------- */

const TEXTO_POSICAO: Record<EstadoDaPosicao, string> = {
  desligada: '',
  buscando: 'Procurando sua localização…',
  ok: 'Localização ativa',
  negada: 'Permita a localização para receber entregas (configurações do app ou do navegador).',
  indisponivel: 'Não foi possível ler a localização. Confira se o GPS está ligado.'
};

function Inicio({
  primeiroNome,
  trabalho,
  posicao,
  ponto,
  noite,
  clima,
  aoMudarOnline
}: {
  primeiroNome: string;
  trabalho: Trabalho | null;
  posicao: EstadoDaPosicao;
  ponto?: [number, number];
  noite: boolean;
  clima: Clima | null;
  aoMudarOnline: (online: boolean) => Promise<void>;
}) {
  const [indo, setIndo] = useState(false);
  const [pedirLocal, setPedirLocal] = useState(false);
  const [localNegada, setLocalNegada] = useState(false);
  const online = Boolean(trabalho?.online);
  const mudar = async (online: boolean) => {
    setIndo(true);
    try {
      await aoMudarOnline(online);
    } finally {
      setIndo(false);
    }
  };
  // Antes de ficar online: se a localização ainda não foi liberada, explica por que precisa e pede.
  const aoTocar = async () => {
    if (online) return mudar(false);
    const nativo = rastreioNativo();
    if (nativo) {
      // App Android: quem pergunta é o próprio Android (o pedido nativo de localização e de avisos).
      const resposta = await nativo.pedirPermissao().catch(() => ({ permitido: false, estado: 'denied' }));
      if (resposta.permitido) return mudar(true);
      setLocalNegada(true);
      setPedirLocal(true);
      return;
    }
    const permissao = await permissaoDeLocal();
    if (permissao === 'granted' || (permissao === 'desconhecida' && localJaLiberada())) return mudar(true);
    setLocalNegada(false);
    setPedirLocal(true);
  };
  const permitir = () => {
    const nativo = rastreioNativo();
    if (nativo) {
      void nativo
        .pedirPermissao()
        .then((resposta) => {
          if (!resposta.permitido) return setLocalNegada(true);
          setPedirLocal(false);
          void mudar(true);
        })
        .catch(() => setLocalNegada(true));
      return;
    }
    if (!('geolocation' in navigator)) return setLocalNegada(true);
    navigator.geolocation.getCurrentPosition(
      () => {
        marcarLocalLiberada();
        setPedirLocal(false);
        void mudar(true);
      },
      (erro) => {
        if (erro.code === erro.PERMISSION_DENIED) setLocalNegada(true);
        else {
          // GPS demorando: a permissão foi dada, o envio continua tentando depois de online.
          setPedirLocal(false);
          void mudar(true);
        }
      },
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  };
  const noCelular = Boolean(rastreioNativo());
  return (
    <section className="trb-inicio">
      <div className="trb-inicio-mapa">
        <Suspense fallback={<div className="trb-mapa" />}>
          <MapaDoEntregador eu={online ? ponto : undefined} apagado={!online} noite={noite} clima={clima} />
        </Suspense>
        {!online && <span className="trb-selo-offline">Você está offline</span>}
      </div>
      <div className={`trb-folha ${online ? 'is-online' : ''}`}>
        <span className="trb-puxador" aria-hidden="true" />
        <div className="trb-folha-status">
          <span className="trb-ponto" aria-hidden="true" />
          <div>
            <h2>{online ? 'Você está online' : `Olá, ${primeiroNome}`}</h2>
            <p>
              {online
                ? noCelular
                  ? 'Procurando entregas perto de você. Pode bloquear a tela: a oferta chega como aviso.'
                  : 'Procurando entregas perto de você. Deixe esta página aberta para receber a oferta.'
                : 'Fique online para receber entregas das lojas perto de você.'}
            </p>
            {online && (posicao === 'negada' || posicao === 'indisponivel') && (
              <small className="is-alerta">{TEXTO_POSICAO[posicao]}</small>
            )}
          </div>
        </div>
        <div className="trb-hoje">
          <div>
            <small>Ganhos de hoje</small>
            <strong>{emReais(trabalho?.ganhos.hoje.centavos ?? 0)}</strong>
          </div>
          <span>
            <b>{trabalho?.ganhos.hoje.entregas ?? 0}</b>
            {trabalho?.ganhos.hoje.entregas === 1 ? 'entrega' : 'entregas'}
          </span>
        </div>
        <button
          type="button"
          className={`trb-online ${online ? 'is-online' : ''}`}
          onClick={() => void aoTocar()}
          disabled={indo || !trabalho}
        >
          {indo ? 'Um instante…' : online ? 'Ficar offline' : 'Ficar online'}
        </button>
      </div>
      {pedirLocal && (
        <div className="trb-local" role="dialog" aria-labelledby="trb-local-titulo">
          <div>
            <h2 id="trb-local-titulo">Ligar a localização?</h2>
            <p>
              Para receber entregas, o app precisa saber onde você está enquanto estiver <b>online</b>: é assim que as
              ofertas chegam para quem está mais perto da loja, e o cliente acompanha a entrega no mapa.
            </p>
            <p>Quando você fica offline, a localização para de ser enviada.</p>
            {localNegada && (
              <p className="trb-local-negada">
                A localização está bloqueada. Libere em Configurações do celular → Apps → Entregador DDQ → Permissões →
                Localização, e toque em Permitir de novo.
              </p>
            )}
            <div className="trb-local-botoes">
              <button type="button" className="ent-botao is-secundario" onClick={() => setPedirLocal(false)}>
                Agora não
              </button>
              <button type="button" className="ent-botao" onClick={permitir}>
                Permitir
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- ganhos e corridas ---------- */

function useCorridas() {
  const [corridas, setCorridas] = useState<Corrida[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api
      .corridas()
      .then((resposta) => setCorridas(resposta.corridas))
      .catch((falha) => setErro(mensagem(falha)));
  }, []);
  return { corridas, erro };
}

function Ganhos({ trabalho }: { trabalho: Trabalho | null }) {
  const { corridas, erro } = useCorridas();
  // Nota das lojas e dos clientes e o repasse da próxima quarta: consulta uma vez ao abrir a aba.
  const [nota, setNota] = useState<{ media: number | null; total: number } | null>(null);
  const [repasse, setRepasse] = useState<Awaited<ReturnType<typeof api.repasse>> | null>(null);
  useEffect(() => {
    void api
      .nota()
      .then(setNota)
      .catch(() => undefined);
    void api
      .repasse()
      .then(setRepasse)
      .catch(() => undefined);
  }, []);
  const porDia = new Map<string, { entregas: number; centavos: number }>();
  for (const corrida of corridas ?? []) {
    const dia = diaEmSaoPaulo(corrida.entregueEm);
    const atual = porDia.get(dia) ?? { entregas: 0, centavos: 0 };
    porDia.set(dia, { entregas: atual.entregas + 1, centavos: atual.centavos + corrida.repasseCentavos });
  }
  return (
    <section className="ent-corpo">
      <div className="trb-placar">
        <div>
          <small>Hoje</small>
          <strong>{emReais(trabalho?.ganhos.hoje.centavos ?? 0)}</strong>
          <span>{plural(trabalho?.ganhos.hoje.entregas ?? 0)}</span>
        </div>
        <div>
          <small>Últimos 7 dias</small>
          <strong>{emReais(trabalho?.ganhos.semana.centavos ?? 0)}</strong>
          <span>{plural(trabalho?.ganhos.semana.entregas ?? 0)}</span>
        </div>
      </div>
      {repasse && (
        <div className={`trb-repasse${repasse.pausado ? ' is-pausado' : ''}`}>
          <small>Repasse de quarta, {repasse.quarta.split('-').reverse().slice(0, 2).join('/')}</small>
          <strong>{emReais(repasse.proxima?.liquidoCentavos ?? 0)}</strong>
          <span>
            {repasse.proxima?.acumula ? 'Abaixo de R$ 10: soma na quarta seguinte.' : 'Cai na chave Pix do seu CPF.'}
            {repasse.proxima && repasse.proxima.abatidoCentavos > 0
              ? ` Débito abatido: ${emReais(repasse.proxima.abatidoCentavos)}.`
              : ''}
          </span>
          {repasse.debitoAbertoCentavos > 0 && (
            <span className="trb-repasse-debito">
              {repasse.pausado
                ? `Débito de ${emReais(repasse.debitoAbertoCentavos)}: entregas pausadas. Fale com o suporte.`
                : `Débito em aberto: ${emReais(repasse.debitoAbertoCentavos)} (até 30% de cada repasse).`}
            </span>
          )}
        </div>
      )}
      {nota && nota.media !== null && (
        <p className="trb-sua-nota">
          <b>★ {nota.media.toLocaleString('pt-BR')}</b> sua nota · {nota.total}{' '}
          {nota.total === 1 ? 'avaliação' : 'avaliações'} de lojas e clientes
        </p>
      )}
      <p className="trb-nota">O repasse vai toda quarta-feira para a chave Pix do seu CPF.</p>
      {erro && <p className="ent-erro">{erro}</p>}
      {corridas && !corridas.length && <p className="trb-vazio">Suas entregas concluídas aparecem aqui.</p>}
      {porDia.size > 0 && (
        <ul className="trb-lista">
          {[...porDia].map(([dia, total]) => (
            <li key={dia}>
              <span>
                {new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', {
                  weekday: 'short',
                  day: '2-digit',
                  month: '2-digit'
                })}
                <small>
                  {total.entregas} {total.entregas === 1 ? 'entrega' : 'entregas'}
                </small>
              </span>
              <b>{emReais(total.centavos)}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Corridas() {
  const { corridas, erro } = useCorridas();
  return (
    <section className="ent-corpo">
      {erro && <p className="ent-erro">{erro}</p>}
      {corridas && !corridas.length && <p className="trb-vazio">Nenhuma entrega concluída ainda.</p>}
      {corridas && corridas.length > 0 && (
        <ul className="trb-lista">
          {corridas.map((corrida) => (
            <li key={corrida.pedido}>
              <span>
                {corrida.loja}
                <small>
                  {new Date(corrida.entregueEm).toLocaleDateString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    timeZone: 'America/Sao_Paulo'
                  })}{' '}
                  às {hora(corrida.entregueEm)} · {km(corrida.kmEntrega)}
                </small>
              </span>
              <b>{emReais(corrida.repasseCentavos)}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- dia, noite e tempo ---------- */

const CHAVE_TEMA = 'ddq_tema';
const lerTema = (): PreferenciaDeTema => {
  try {
    const valor = window.localStorage.getItem(CHAVE_TEMA);
    return valor === 'dia' || valor === 'noite' ? valor : 'auto';
  } catch {
    return 'auto';
  }
};

/** Tempo onde o entregador está (a cada 15 min) e o tema do app: automático pelo sol, ou a escolha dele. */
function useTemaEClima(ponto?: [number, number]) {
  const [preferencia, setPreferencia] = useState<PreferenciaDeTema>(lerTema);
  const [clima, setClima] = useState<Clima | null>(null);
  const [agora, setAgora] = useState(() => new Date());
  // Região com 2 casas (~1 km): mexer uns metros não consulta de novo.
  const regiao = ponto ? `${ponto[0].toFixed(2)},${ponto[1].toFixed(2)}` : '';
  useEffect(() => {
    if (!regiao) return;
    const [lat, lng] = regiao.split(',').map(Number);
    const buscar = () =>
      void api
        .clima(lat!, lng!)
        .then((resposta) => setClima(resposta.clima))
        .catch(() => undefined);
    buscar();
    const id = window.setInterval(buscar, 15 * 60_000);
    return () => window.clearInterval(id);
  }, [regiao]);
  useEffect(() => {
    const id = window.setInterval(() => setAgora(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const noite = eNoite(preferencia, clima, agora);
  useEffect(() => {
    document.documentElement.dataset.tema = noite ? 'noite' : 'dia';
  }, [noite]);
  const mudarPreferencia = (nova: PreferenciaDeTema) => {
    setPreferencia(nova);
    try {
      window.localStorage.setItem(CHAVE_TEMA, nova);
    } catch {
      /* vale só nesta abertura */
    }
  };
  return { noite, clima, preferencia, mudarPreferencia };
}

/* ---------- entrega concluída e preferências ---------- */

function EntregaConcluida({
  centavos,
  titulo = 'Entrega concluída!',
  hojeCentavos,
  hojeEntregas,
  aoFechar
}: {
  centavos: number;
  titulo?: string;
  hojeCentavos: number;
  hojeEntregas: number;
  aoFechar: () => void;
}) {
  const moedas = useRef(
    Array.from({ length: 18 }, (_, indice) => ({
      id: indice,
      esquerda: Math.random() * 92,
      atraso: Math.random() * 0.6
    }))
  );
  return (
    <div className="trb-concluida" role="dialog" aria-labelledby="trb-concluida-titulo">
      {moedas.current.map((moeda) => (
        <span
          key={moeda.id}
          className="trb-moeda"
          style={{ left: `${moeda.esquerda}%`, animationDelay: `${moeda.atraso}s` }}
          aria-hidden="true"
        />
      ))}
      <div className="trb-concluida-miolo">
        <span className="trb-concluida-check" aria-hidden="true">
          ✓
        </span>
        <h2 id="trb-concluida-titulo">{titulo}</h2>
        <strong>+ {emReais(centavos)}</strong>
        <p>
          Hoje: {emReais(hojeCentavos)} em {plural(hojeEntregas)}
        </p>
      </div>
      <button type="button" className="ent-botao" onClick={aoFechar}>
        Voltar ao início
      </button>
    </div>
  );
}

function PreferenciasDeSom({
  tema,
  aoMudarTema
}: {
  tema: PreferenciaDeTema;
  aoMudarTema: (tema: PreferenciaDeTema) => void;
}) {
  const [preferencias, setPreferencias] = useState(lerPreferencias);
  const mudar = (campo: 'voz' | 'sons') => {
    const novas = { ...preferencias, [campo]: !preferencias[campo] };
    setPreferencias(novas);
    salvarPreferencias(novas);
    if (campo === 'voz' && novas.voz) void falar('Voz ligada');
    if (campo === 'sons' && novas.sons) tocar('mensagem');
  };
  return (
    <section className="ent-corpo trb-preferencias" aria-label="Aparência, sons e voz">
      <div className="trb-tema" role="radiogroup" aria-label="Aparência">
        <span>Aparência</span>
        {(
          [
            ['auto', 'Automática'],
            ['dia', 'Dia'],
            ['noite', 'Noite']
          ] as const
        ).map(([valor, nome]) => (
          <button
            key={valor}
            type="button"
            role="radio"
            aria-checked={tema === valor}
            className={tema === valor ? 'is-ativo' : ''}
            onClick={() => aoMudarTema(valor)}
          >
            {nome}
          </button>
        ))}
        <small>Automática: muda sozinha com o nascer e o pôr do sol de onde você está.</small>
      </div>
      <label>
        <input type="checkbox" checked={preferencias.voz} onChange={() => mudar('voz')} />
        <span>
          Voz ao ficar online e offline
          <small>
            Se a voz soar estranha, escolha o Google em Configurações → Acessibilidade → Saída de texto para fala.
          </small>
        </span>
      </label>
      <label>
        <input type="checkbox" checked={preferencias.sons} onChange={() => mudar('sons')} />
        <span>
          Sons do app
          <small>Toque da oferta, moedas da entrega concluída e mensagem nova.</small>
        </span>
      </label>
    </section>
  );
}

/* ---------- app do aprovado ---------- */

export function AppDeTrabalho({ situacao, conta }: { situacao: Situacao; conta: ReactNode }) {
  const [trabalho, setTrabalho] = useState<Trabalho | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const atualizar = useCallback(async () => {
    try {
      const novo = await api.trabalho();
      setTrabalho(novo);
      if (novo.aviso) setAviso(novo.aviso);
      setErro('');
    } catch (falha) {
      setErro(mensagem(falha));
    }
  }, []);
  // Online ou com entrega: consulta a cada 3 s (a oferta tem 20 s). Offline: a cada 30 s, só para os ganhos.
  const ativo = Boolean(trabalho?.online || trabalho?.entrega);
  useEffect(() => {
    void atualizar();
    const id = window.setInterval(() => void atualizar(), ativo ? 3000 : 30_000);
    const aoVoltar = () => document.visibilityState === 'visible' && void atualizar();
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [ativo, atualizar]);
  const { estado: posicao, ponto } = usePosicao(ativo);
  const tema = useTemaEClima(ponto);
  // Mensagem nova numa conversa da entrega: aviso curto.
  const naoLidasAntes = useRef(0);
  useEffect(() => {
    const agora = trabalho?.mensagensNaoLidas ?? 0;
    if (agora > naoLidasAntes.current) tocar('mensagem');
    naoLidasAntes.current = agora;
  }, [trabalho?.mensagensNaoLidas]);
  usePushNoCelular();
  const [concluida, setConcluida] = useState<{
    centavos: number;
    titulo?: string;
    hojeCentavos: number;
    hojeEntregas: number;
  } | null>(null);
  const mudarOnline = async (online: boolean) => {
    try {
      await api.ficarOnline(online);
      tocar(online ? 'online' : 'offline');
      window.setTimeout(() => void falar(online ? 'Você está online' : 'Você está offline'), 350);
      await atualizar();
    } catch (falha) {
      setErro(mensagem(falha));
    }
  };
  const responder = async (aceitou: boolean) => {
    if (!trabalho?.oferta) return;
    try {
      if (aceitou) await api.aceitar(trabalho.oferta.pedido);
      else await api.recusar(trabalho.oferta.pedido);
    } catch (falha) {
      setAviso(mensagem(falha));
    }
    await atualizar();
  };
  const primeiroNome = situacao.entregador.nome.split(' ')[0];
  return (
    <main className="ent-tela trb-tela">
      <Farol
        vencimentos={documentosVencendo(situacao.entregador, new Date().toISOString().slice(0, 10))}
        nome={situacao.entregador.nome}
        equipe={Boolean(situacao.entregador.contaGestor)}
        trabalho={trabalho}
        posicao={posicao}
      />
      {erro && <p className="ent-erro is-faixa">{erro}</p>}
      {aviso && (
        <div className="trb-aviso" role="status">
          <p>{aviso}</p>
          <button type="button" onClick={() => setAviso('')}>
            Ok
          </button>
        </div>
      )}
      {trabalho?.entrega ? (
        // Com entrega em andamento, o app inteiro é a entrega (sem abas).
        <TelaDaEntrega
          entrega={trabalho.entrega}
          ponto={ponto}
          naoLidas={trabalho.mensagensNaoLidas}
          noite={tema.noite}
          clima={tema.clima}
          aoMudar={atualizar}
          aoConcluir={async (centavos, tituloDaTela) => {
            tocar('moedas');
            await atualizar();
            const hoje = (await api.trabalho().catch(() => null))?.ganhos.hoje;
            setConcluida({
              centavos,
              titulo: tituloDaTela,
              hojeCentavos: hoje?.centavos ?? centavos,
              hojeEntregas: hoje?.entregas ?? 1
            });
          }}
        />
      ) : (
        <Routes>
          <Route path="/ganhos" element={<Ganhos trabalho={trabalho} />} />
          <Route path="/corridas" element={<Corridas />} />
          <Route
            path="/conta"
            element={
              <>
                <PreferenciasDeSom tema={tema.preferencia} aoMudarTema={tema.mudarPreferencia} />
                {conta}
              </>
            }
          />
          <Route
            path="*"
            element={
              <Inicio
                primeiroNome={primeiroNome}
                trabalho={trabalho}
                posicao={posicao}
                ponto={ponto}
                noite={tema.noite}
                clima={tema.clima}
                aoMudarOnline={mudarOnline}
              />
            }
          />
        </Routes>
      )}
      {!trabalho?.entrega && <Abas />}
      {concluida && <EntregaConcluida {...concluida} aoFechar={() => setConcluida(null)} />}
      {trabalho?.oferta && !trabalho.entrega && (
        <TelaDaOferta key={trabalho.oferta.pedido} oferta={trabalho.oferta} aoResponder={responder} />
      )}
    </main>
  );
}
