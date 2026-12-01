import { useCallback, useEffect, useState } from 'react';
import { ATENDENTE_IA, WHATSAPP } from '../../config/recursos';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api/client';
import type { StorefrontDelivery, StorefrontSettings, WhatsAppStatus } from '../../types';
import { openingStatus } from '../../utils/horario';
import { Icon, type IconName } from '../Icon';
import { CardapioDigitalDialog } from './CardapioDigitalDialog';

type Situacao = 'ok' | 'aviso' | 'erro';

/** Um item da faixa: ícone, rótulo, situação (cor) e o que acontece ao clicar. */
function Item({
  icone,
  rotulo,
  valor,
  situacao,
  onClick,
  titulo
}: {
  icone: IconName;
  rotulo: string;
  valor: string;
  situacao: Situacao;
  onClick: () => void;
  titulo: string;
}) {
  return (
    <button type="button" className={`loja-item is-${situacao}`} onClick={onClick} title={titulo}>
      <span className="loja-item-icone" aria-hidden="true">
        <Icon name={icone} />
        <i />
      </span>
      <span className="loja-item-texto">
        <small>{rotulo}</small>
        <strong>{valor}</strong>
      </span>
    </button>
  );
}

/**
 * Faixa fixa do PDV com a situação da loja: cardápio digital (link, QR Code), loja aberta ou pausada,
 * WhatsApp, atendente de IA e impressão. Cada item leva à tela onde se resolve.
 */
export function StoreStatusBar({ loja }: { loja: string }) {
  const navigate = useNavigate();
  const [vitrine, setVitrine] = useState<StorefrontSettings | null>(null);
  const [entrega, setEntrega] = useState<StorefrontDelivery | null | undefined>(undefined);
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null);
  const [atendente, setAtendente] = useState<{ enabled: boolean; configured: boolean } | null>(null);
  const [impressao, setImpressao] = useState<{ enabled: boolean } | null>(null);
  const [cardapioAberto, setCardapioAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [, setRelogio] = useState(0);

  const carregar = useCallback(() => {
    api
      .storefrontAdmin()
      .then(({ settings, delivery }) => {
        setVitrine(settings);
        setEntrega(delivery);
      })
      .catch(() => undefined);
    api
      .whatsappStatus()
      .then(setWhatsapp)
      .catch(() => undefined);
    api
      .attendant()
      .then(setAtendente)
      .catch(() => setAtendente(null));
    api
      .printSettings()
      .then(setImpressao)
      .catch(() => setImpressao(null));
  }, []);

  useEffect(() => {
    carregar();
    // Confere de novo a cada minuto: o horário de funcionamento abre e fecha a loja sozinho.
    const timer = window.setInterval(() => {
      setRelogio((valor) => valor + 1);
      carregar();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  const abrir = (tela: string) => navigate({ pathname: '/dashboard', search: `?tela=${tela}` });

  const horario = vitrine ? openingStatus(vitrine.openingHours) : null;
  const lojaSituacao: { valor: string; situacao: Situacao; titulo: string } = !vitrine
    ? { valor: '…', situacao: 'aviso', titulo: '' }
    : !vitrine.enabled
      ? { valor: 'Cardápio desligado', situacao: 'erro', titulo: 'O cardápio digital está desligado.' }
      : !vitrine.acceptingOrders
        ? { valor: 'Pausada', situacao: 'aviso', titulo: 'Clique para voltar a receber pedidos.' }
        : horario && !horario.open
          ? { valor: 'Fechada', situacao: 'erro', titulo: horario.text || 'Fora do horário de funcionamento.' }
          : {
              valor: horario?.text ? horario.text.replace('Aberto até', 'Aberta até') : 'Aberta',
              situacao: 'ok',
              titulo: 'Clique para pausar os pedidos novos.'
            };

  // Sem área de entrega ativa, o cardápio digital só oferece retirada: o aviso fica à vista no PDV.
  const areasAtivas = entrega?.zones.filter((zona) => zona.active).length ?? 0;
  const entregaSituacao: { valor: string; situacao: Situacao; titulo: string } =
    entrega === undefined || !vitrine
      ? { valor: '…', situacao: 'aviso', titulo: '' }
      : !vitrine.deliveryEnabled
        ? { valor: 'Desligada', situacao: 'aviso', titulo: 'A entrega está desligada no cardápio digital.' }
        : !areasAtivas
          ? {
              valor: 'Sem área',
              situacao: 'erro',
              titulo: 'Sem área de entrega cadastrada, o cardápio digital só aceita retirada. Clique para cadastrar.'
            }
          : {
              valor: areasAtivas === 1 ? '1 área' : `${areasAtivas} áreas`,
              situacao: 'ok',
              titulo: 'Abrir as áreas de entrega'
            };

  const alternarPausa = async () => {
    if (!vitrine || salvando) return;
    if (!vitrine.enabled || (horario && !horario.open && vitrine.acceptingOrders)) return abrir('horarios');
    const pausar = vitrine.acceptingOrders;
    if (
      !window.confirm(
        pausar
          ? 'Pausar os pedidos novos? O cardápio continua no ar, mas ninguém consegue pedir até você voltar.'
          : 'Voltar a receber pedidos pelo cardápio digital?'
      )
    )
      return;
    setSalvando(true);
    try {
      setVitrine(await api.saveStorefrontSettings({ acceptingOrders: !pausar }));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Não foi possível alterar agora.');
    } finally {
      setSalvando(false);
    }
  };

  // Pelo QR Code o registro da conexão fica mesmo com a sessão caída (erro, aberta em outro lugar): vale o estado dela.
  const whatsappConectado =
    Boolean(whatsapp?.configured) && (whatsapp?.provider !== 'web' || whatsapp.web?.status === 'conectado');
  const reconectando = whatsapp?.web?.status === 'reconectando';
  const desktop = Boolean(window.deliverydqDesktop?.imprimir);

  return (
    <div className="loja-faixa" role="region" aria-label="Situação da loja">
      <button type="button" className="loja-cardapio" onClick={() => setCardapioAberto(true)} disabled={!vitrine?.slug}>
        <Icon name="cart" />
        <span>
          <strong>Cardápio digital</strong>
          <small>Link e QR Code da loja</small>
        </span>
      </button>
      <div className="loja-itens">
        <Item
          icone="store"
          rotulo="Loja"
          valor={lojaSituacao.valor}
          situacao={lojaSituacao.situacao}
          titulo={lojaSituacao.titulo}
          onClick={() => void alternarPausa()}
        />
        <Item
          icone="scooter"
          rotulo="Entrega"
          valor={entregaSituacao.valor}
          situacao={entregaSituacao.situacao}
          titulo={entregaSituacao.titulo}
          onClick={() => abrir('areas-de-entrega')}
        />
        {WHATSAPP && (
        <Item
          icone="chat"
          rotulo="WhatsApp"
          valor={reconectando ? 'Reconectando' : whatsappConectado ? 'Conectado' : 'Desconectado'}
          situacao={reconectando ? 'aviso' : whatsappConectado ? 'ok' : 'erro'}
          titulo="Abrir a tela do WhatsApp"
          onClick={() => abrir('whatsapp')}
        />
        )}
        {ATENDENTE_IA && (
          <Item
            icone="bot"
            rotulo="Atendente IA"
            valor={!atendente ? '—' : atendente.enabled && atendente.configured ? 'Ligado' : 'Desligado'}
            situacao={atendente?.enabled && atendente.configured ? 'ok' : 'aviso'}
            titulo="Abrir o atendente de IA"
            onClick={() => abrir('atendente-ia')}
          />
        )}
        <Item
          icone="printer"
          rotulo="Impressão"
          valor={!impressao ? '—' : impressao.enabled ? (desktop ? 'Automática' : 'Ligada') : 'Desligada'}
          situacao={impressao?.enabled ? 'ok' : 'aviso'}
          titulo="Abrir a impressora"
          onClick={() => abrir('impressora')}
        />
      </div>
      {cardapioAberto && vitrine?.slug && (
        <CardapioDigitalDialog slug={vitrine.slug} loja={loja} onClose={() => setCardapioAberto(false)} />
      )}
    </div>
  );
}
