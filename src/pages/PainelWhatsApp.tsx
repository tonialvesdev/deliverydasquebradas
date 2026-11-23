import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { emptyDraft } from '../components/pdv/orders';
import { PdvOrderBuilder } from '../components/pdv/PdvOrderBuilder';
import { usePdvCatalog } from '../components/pdv/usePdvCatalog';
import { usePdvSettings } from '../components/pdv/usePdvSettings';
import { api } from '../services/api/client';

type Conversation = Awaited<ReturnType<typeof api.robotConversations>>['conversations'][number];

const MAPA_KEY = 'maispedido:painel-whatsapp:conversas';
const normalizar = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
const digitos = (texto: string) => texto.replace(/\D/g, '');
const hora = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';

/** Conversas que a pessoa ligou à mão ("Esta conversa é…"), lembradas neste computador. */
function lerMapa(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(MAPA_KEY) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Acha a conversa aberta no WhatsApp: pelo número (contato não salvo), pela escolha guardada ou pelo nome. */
function acharConversa(nome: string, conversas: Conversation[]) {
  if (!nome) return undefined;
  const numero = digitos(nome);
  if (numero.length >= 10) {
    const porNumero = conversas.find((item) => item.contact.endsWith(numero.slice(-10)));
    if (porNumero) return porNumero;
  }
  const guardada = lerMapa()[normalizar(nome)];
  if (guardada) {
    const escolhida = conversas.find((item) => item.contact === guardada);
    if (escolhida) return escolhida;
  }
  const alvo = normalizar(nome);
  return conversas.find((item) => item.name && normalizar(item.name) === alvo);
}

/**
 * Painel ao lado do WhatsApp (app desktop): mostra se o robô está respondendo a conversa aberta, pausa e retoma,
 * pausa sozinho quando alguém da loja começa a digitar e abre um PDV compacto para fazer o pedido do cliente
 * sem sair da conversa.
 */
export function PainelWhatsApp() {
  const ponte = typeof window !== 'undefined' ? window.maispedidoDesktop?.painelWhatsApp : undefined;
  const [business, setBusiness] = useState<{ id: string; name: string } | null>(null);
  const [aberto, setAberto] = useState(true);
  const [nomeConversa, setNomeConversa] = useState('');
  const [lista, setLista] = useState<{
    enabled: boolean;
    configured: boolean;
    mode?: 'ai' | 'rules';
    conversations: Conversation[];
  } | null>(null);
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [modo, setModo] = useState<'robo' | 'pedido'>('robo');
  const [pedidoCriado, setPedidoCriado] = useState('');
  const [mapaVersao, setMapaVersao] = useState(0);

  useEffect(() => {
    api
      .dashboard()
      .then((data) => setBusiness({ id: data.business.id, name: data.business.name }))
      .catch(() => undefined);
    void ponte?.estado().then((estado) => setAberto(estado.aberto));
    void ponte?.conversaAtual().then(setNomeConversa);
    return ponte?.aoMudarConversa((nome) => {
      setNomeConversa(nome);
      setAviso('');
      setPedidoCriado('');
    });
  }, [ponte]);

  const carregar = useCallback(
    () =>
      api
        .robotConversations()
        .then(setLista)
        .catch(() => setLista((atual) => atual ?? { enabled: false, configured: false, conversations: [] })),
    []
  );
  useEffect(() => {
    void carregar();
    const timer = window.setInterval(() => void carregar(), 10_000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const conversa = useMemo(
    () => acharConversa(nomeConversa, lista?.conversations ?? []),
    [nomeConversa, lista, mapaVersao]
  );
  const conversaRef = useRef(conversa);
  conversaRef.current = conversa;

  const pausar = useCallback(
    async (motivo: string) => {
      const atual = conversaRef.current;
      if (!atual) return;
      setOcupado(true);
      try {
        await api.pauseRobot(atual.contact, 12);
        setAviso(motivo);
        await carregar();
      } catch (erro) {
        setAviso(erro instanceof Error ? erro.message : 'Não foi possível pausar o robô.');
      } finally {
        setOcupado(false);
      }
    },
    [carregar]
  );

  // Alguém da loja começou a digitar nesta conversa: o robô pausa na hora.
  useEffect(
    () =>
      ponte?.aoDigitar(() => {
        if (conversaRef.current?.robot.state === 'on') void pausar('Robô pausado porque você começou a digitar.');
      }),
    [ponte, pausar]
  );

  const retomar = async () => {
    if (!conversa) return;
    setOcupado(true);
    try {
      await api.releaseAttendantHandoff(conversa.contact);
      setAviso('O robô voltou a responder esta conversa.');
      await carregar();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : 'Não foi possível retomar o robô.');
    } finally {
      setOcupado(false);
    }
  };

  const ligarRobo = async (ligar: boolean) => {
    setOcupado(true);
    try {
      if (lista?.mode === 'rules') {
        // Sem IA: o robô são as respostas automáticas.
        const { settings } = await api.autoReplies();
        await api.saveAutoReplies({ ...settings, enabled: ligar });
      } else {
        const atual = await api.attendant();
        await api.saveAttendant({ enabled: ligar, instructions: atual.instructions, takeOrders: atual.takeOrders });
      }
      setAviso(ligar ? 'Robô ligado em todas as conversas.' : 'Robô pausado em todas as conversas.');
      await carregar();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : 'Não foi possível mudar o robô.');
    } finally {
      setOcupado(false);
    }
  };

  const ligarConversa = (contact: string) => {
    const mapa = lerMapa();
    mapa[normalizar(nomeConversa)] = contact;
    try {
      window.localStorage.setItem(MAPA_KEY, JSON.stringify(mapa));
    } catch {
      // vale só agora
    }
    setMapaVersao((versao) => versao + 1);
  };

  const alternar = async () => {
    const estado = await ponte?.alternar(!aberto);
    setAberto(estado?.aberto ?? !aberto);
  };

  const estado = conversa?.robot.state;
  const situacao =
    !lista || !nomeConversa
      ? null
      : !lista.configured
        ? { tom: 'off', texto: 'Robô inativo: falta a chave da IA no servidor.' }
        : !lista.enabled
          ? { tom: 'off', texto: 'Robô pausado em todas as conversas.' }
          : !conversa
            ? null
            : estado === 'on'
              ? { tom: 'on', texto: 'O robô está respondendo esta conversa.' }
              : estado === 'paused'
                ? { tom: 'paused', texto: `Robô pausado nesta conversa até ${hora(conversa.robot.until)}.` }
                : estado === 'human'
                  ? {
                      tom: 'paused',
                      texto: `Você assumiu esta conversa: o robô volta às ${hora(conversa.robot.until)}.`
                    }
                  : { tom: 'off', texto: 'Robô desligado.' };

  // Recolhido: faixa estreita com a situação e o botão de abrir.
  if (!aberto)
    return (
      <div className={`painel-wa is-faixa tom-${situacao?.tom ?? 'none'}`}>
        <button type="button" onClick={() => void alternar()} aria-label="Abrir o painel do robô e do pedido">
          <Icon name="chevronDown" />
        </button>
        <span className="painel-wa-bolinha" title={situacao?.texto ?? 'Robô'} aria-hidden="true">
          <Icon name="bot" />
        </span>
        <button
          type="button"
          onClick={() => {
            setModo('pedido');
            void alternar();
          }}
          aria-label="Fazer pedido"
        >
          <Icon name="cart" />
        </button>
      </div>
    );

  return (
    <div className="painel-wa">
      <header className="painel-wa-topo">
        <div>
          <strong>Robô e pedido</strong>
          <small>{nomeConversa || 'Abra uma conversa no WhatsApp'}</small>
        </div>
        <button type="button" onClick={() => void alternar()} aria-label="Recolher o painel">
          <Icon name="close" />
        </button>
      </header>

      {modo === 'robo' ? (
        <div className="painel-wa-corpo">
          {situacao && (
            <p className={`painel-wa-situacao tom-${situacao.tom}`} role="status">
              <Icon name="bot" />
              {situacao.texto}
            </p>
          )}
          {aviso && <p className="painel-wa-aviso">{aviso}</p>}

          {nomeConversa && lista && !conversa && (
            <div className="painel-wa-escolha">
              <small>
                Não achamos "{nomeConversa}" nas mensagens recebidas pelo sistema. Se for um destes, escolha para ligar
                a conversa:
              </small>
              <select value="" onChange={(event) => event.target.value && ligarConversa(event.target.value)}>
                <option value="">Escolher conversa…</option>
                {lista.conversations.slice(0, 30).map((item) => (
                  <option key={item.contact} value={item.contact}>
                    {item.name || item.contact} · {item.contact}
                  </option>
                ))}
              </select>
            </div>
          )}

          {conversa && lista?.enabled && lista.configured && (
            <div className="painel-wa-acoes">
              {estado === 'on' ? (
                <button type="button" disabled={ocupado} onClick={() => void pausar('Robô pausado nesta conversa.')}>
                  Pausar nesta conversa
                </button>
              ) : (
                <button type="button" disabled={ocupado} onClick={() => void retomar()}>
                  Retomar o robô nesta conversa
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            className="painel-wa-pedido"
            disabled={!business}
            onClick={() => {
              setPedidoCriado('');
              setModo('pedido');
            }}
          >
            <Icon name="cart" />
            {nomeConversa ? `Fazer pedido para ${conversa?.name || nomeConversa}` : 'Fazer pedido'}
          </button>
          {pedidoCriado && (
            <p className="painel-wa-aviso">
              {pedidoCriado}{' '}
              <button type="button" onClick={() => ponte?.abrirNoSistema('/dashboard?tela=pdv')}>
                Ver no PDV
              </button>
            </p>
          )}

          {lista?.configured && (
            <div className="painel-wa-geral">
              <span>Robô em todas as conversas</span>
              <button type="button" disabled={ocupado} onClick={() => void ligarRobo(!lista.enabled)}>
                {lista.enabled ? 'Pausar o robô' : 'Ligar o robô'}
              </button>
            </div>
          )}
          <small className="painel-wa-dica">
            O robô pausa sozinho quando você começa a digitar na conversa e volta depois de 12 horas (ou quando você
            clicar em Retomar).
          </small>
        </div>
      ) : business ? (
        <PedidoCompacto
          businessId={business.id}
          nome={conversa?.name || (digitos(nomeConversa).length >= 10 ? '' : nomeConversa)}
          telefone={conversa?.contact || (digitos(nomeConversa).length >= 10 ? digitos(nomeConversa) : '')}
          onVoltar={() => setModo('robo')}
          onCriado={(numero) => {
            setPedidoCriado(`Pedido #${numero} criado.`);
            setModo('robo');
          }}
        />
      ) : null}
    </div>
  );
}

/** PDV compacto: o mesmo formulário de novo pedido do PDV, já com o nome e o telefone do cliente da conversa. */
function PedidoCompacto({
  businessId,
  nome,
  telefone,
  onVoltar,
  onCriado
}: {
  businessId: string;
  nome: string;
  telefone: string;
  onVoltar: () => void;
  onCriado: (numero: number) => void;
}) {
  const catalog = usePdvCatalog(businessId);
  const settings = usePdvSettings(businessId);
  const inicial = useMemo(() => ({ ...emptyDraft(), customer: nome, phone: telefone }), [nome, telefone]);
  return (
    <div className="painel-wa-pdv">
      <PdvOrderBuilder
        businessId={businessId}
        products={catalog.products}
        categories={catalog.categories}
        storefrontSlug={catalog.storefrontSlug}
        orders={[]}
        initial={inicial}
        autoAccept={settings.autoAccept}
        tableCount={settings.tableCount}
        onTableCountChange={settings.setTableCount}
        onClose={onVoltar}
        onSaved={(saved) => onCriado(saved.ticketNumber ?? saved.orderNumber)}
      />
    </div>
  );
}
