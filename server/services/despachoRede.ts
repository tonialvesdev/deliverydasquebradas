import type { Business, StorefrontDelivery, StorefrontOrder } from '../../src/types';
import {
  elegiveis,
  exigeCodigo,
  gerarCodigo,
  kmPelasRuas,
  DISTANCIA_MAXIMA_AUSENTE_M,
  ESPERA_CLIENTE_AUSENTE_MS,
  OFERTA_SEGUNDOS,
  POSICAO_VALIDA_MS,
  PROXIMA_ETAPA,
  type EtapaEntrega,
  type Ponto,
  type PresencaRede
} from '../../src/utils/despachoRede';
import { distanciaKm } from '../../src/utils/coberturaEntrega';
import { checkinValendo, codigoLido, type CheckinDaLoja } from '../../src/utils/checkinQr';
import { temDocumentoVencido } from '../../src/utils/redeEntregadores';
import { pausadoPorDebito } from '../../src/utils/repasses';
import { repasseDaEntrega, type AdicionalDoRepasse } from '../../src/utils/freteRede';
import { configDaRede } from './configRede';
import { climaAgora } from './clima';
import { findOne, mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { changeOrderStatus } from '../routes/storefront';
import { forgetLocation, LOCATIONS, type CourierLocation } from './couriers';
import { onAnyLiveEvent, publishLiveEvent } from './liveEvents';
import { guardarDocumento, lerDocumento, todosEntregadores } from './redeEntregadores';
import { kmDaRota, minutosAteLoja } from './rotas';
import { avisarOfertaPorPush, pushLigado } from './pushEntregador';

/**
 * Entregas da rede (fase 3): a loja chama, o sistema oferece a um entregador por vez (20 s para responder), o
 * primeiro que aceita leva. Cada pedido tem uma "chamada" com todas as ofertas (auditoria) e as etapas da entrega.
 */

export const COLECAO_PRESENCA = 'rede-presenca';
export const COLECAO_CHAMADAS = 'rede-chamadas';
/** Check-in por QR de cada loja (src/utils/checkinQr). */
export const COLECAO_CHECKIN = 'rede-checkin';
export const checkinDaLoja = (lojaId: string) => findOne<CheckinDaLoja>(COLECAO_CHECKIN, lojaId);
/** Sem as coordenadas do cliente, a entrega é estimada nesta distância (só para veículo e repasse). */
const KM_SEM_ENDERECO = 3;
const TENTATIVAS_DE_CODIGO = 5;

export type OfertaGuardada = {
  entregadorId: string;
  enviadaEm: string;
  expiraEm: string;
  kmAteLoja: number;
  resposta?: 'aceita' | 'recusada' | 'expirada' | 'cancelada';
  respondidaEm?: string;
};

export type Chamada = {
  /** = id do pedido */
  id: string;
  businessId: string;
  situacao: 'procurando' | 'aceita' | 'sem_entregador' | 'cancelada' | 'entregue';
  loja: Ponto;
  cliente?: Ponto;
  kmEntrega: number;
  repasseCentavos: number;
  exigeCodigo: boolean;
  codigo?: string;
  errosDeCodigo?: number;
  ofertas: OfertaGuardada[];
  entregadorId?: string;
  etapa?: EtapaEntrega;
  etapas: { etapa: EtapaEntrega; em: string }[];
  aceitaEm?: string;
  entregueEm?: string;
  motivo?: string;
  /** Cliente não atende: quando o entregador começou a esperar e a foto que tirou no fim. */
  ausente?: { iniciadoEm: string; fotoArquivo?: string; fotoEm?: string; distanciaM?: number };
  /** Como a entrega terminou (o entregador recebe nos dois casos). */
  resultado?: 'entregue' | 'cliente_ausente' | 'cliente_recusou';
  /** Adicionais do repasse (noite, chuva) somados no valor, para o entregador e a Central verem. */
  adicionais?: AdicionalDoRepasse[];
  /** Nota que a loja deu ao entregador depois da entrega (1 a 5). */
  notaDaLoja?: { nota: number; em: string };
  /** Contestação do cliente decidida pelo atendimento (manter, reembolso pelo DDQ ou reembolso com débito). */
  contestacao?: { decisao: DecisaoDaContestacao; por: string; em: string };
  /** Entrega tirada do entregador (loja cancelou ou trocou): ele vê o motivo uma vez no app. */
  avisoPendente?: boolean;
  criadaEm: string;
  atualizadaEm: string;
};

const reais = (centavos: number) => Math.round(centavos) / 100;
const ofertaAtual = (chamada: Chamada) => {
  const ultima = chamada.ofertas[chamada.ofertas.length - 1];
  return chamada.situacao === 'procurando' && ultima && !ultima.resposta ? ultima : undefined;
};
export const chamadaDoPedido = (orderId: string) => findOne<Chamada>(COLECAO_CHAMADAS, orderId);

async function entregadoresOcupados() {
  const chamadas = await readCollection<Chamada>(COLECAO_CHAMADAS);
  return new Set(
    chamadas.filter((item) => item.situacao === 'aceita' && item.entregadorId).map((item) => item.entregadorId!)
  );
}

/** Próximo entregador da fila (ou ninguém), sem repetir quem já recebeu esta oferta. */
async function proximoElegivel(
  chamada: Pick<Chamada, 'loja' | 'kmEntrega' | 'ofertas'>,
  agora: number,
  pelaRota = true
) {
  const [entregadores, presencas, ocupados] = await Promise.all([
    todosEntregadores(),
    readCollection<PresencaRede>(COLECAO_PRESENCA),
    entregadoresOcupados()
  ]);
  const tentados = new Set(chamada.ofertas.map((oferta) => oferta.entregadorId));
  // Quem tem oferta aberta em outro pedido também está ocupado: uma oferta por vez para cada entregador.
  for (const outra of await readCollection<Chamada>(COLECAO_CHAMADAS)) {
    const aberta = ofertaAtual(outra);
    if (aberta) ocupados.add(aberta.entregadorId);
  }
  // Documento vencido (CNH, documento do veículo, antecedentes): sem ofertas até a Central aprovar o novo.
  // Débito em aberto acima de R$ 150: pausado até falar com o suporte.
  const hoje = new Date(agora).toISOString().slice(0, 10);
  const debitos = new Map<string, number>();
  for (const debito of await readCollection<DebitoRede>(COLECAO_DEBITOS))
    if (debito.situacao === 'aberto')
      debitos.set(debito.entregadorId, (debitos.get(debito.entregadorId) ?? 0) + debito.centavos);
  const lista = elegiveis(
    entregadores.filter(
      (entregador) =>
        !entregador.excluidoEm &&
        !temDocumentoVencido(entregador, hoje) &&
        !pausadoPorDebito(debitos.get(entregador.id) ?? 0)
    ),
    presencas,
    ocupados,
    chamada.loja,
    chamada.kmEntrega,
    agora,
    tentados
  );
  if (!pelaRota || lista.length < 2) return lista;
  // Com a rota real ligada, a ordem passa a ser pelo tempo de verdade até a loja (moto e carro; bike e a pé ficam
  // com a estimativa, porque o caminho deles é outro).
  const porId = new Map(presencas.map((presenca) => [presenca.id, presenca]));
  const veiculo = new Map(entregadores.map((entregador) => [entregador.id, entregador.veiculo]));
  const motorizados = lista.filter((item) => ['moto', 'carro'].includes(veiculo.get(item.id) ?? ''));
  const minutos = await minutosAteLoja(
    motorizados.map((item) => ({ latitude: porId.get(item.id)!.latitude!, longitude: porId.get(item.id)!.longitude! })),
    chamada.loja
  );
  if (!minutos) return lista;
  motorizados.forEach((item, indice) => {
    if (minutos[indice] !== null) item.minutosAteLoja = minutos[indice]!;
  });
  return lista.sort((a, b) => a.minutosAteLoja - b.minutosAteLoja || a.kmAteLoja - b.kmAteLoja);
}

const novaOferta = (entregadorId: string, kmAteLoja: number, agora: number): OfertaGuardada => ({
  entregadorId,
  kmAteLoja,
  enviadaEm: new Date(agora).toISOString(),
  expiraEm: new Date(agora + OFERTA_SEGUNDOS * 1000).toISOString()
});

export type ResultadoChamada = { chamada: Chamada } | { erro: string; status: number };

/** A loja chama um entregador da rede para o pedido. Sem ninguém elegível, nada é prometido. */
export async function chamarEntregador(
  business: Business,
  orderId: string,
  agora = Date.now()
): Promise<ResultadoChamada> {
  const pedido = await findOne<StorefrontOrder>('storefront-orders', orderId);
  if (!pedido || pedido.businessId !== business.id) return { erro: 'Pedido não encontrado.', status: 404 };
  if (pedido.fulfillment !== 'delivery') return { erro: 'Só pedidos de entrega usam a rede.', status: 400 };
  if (pedido.status === 'finished' || pedido.status === 'cancelled' || pedido.status === 'waiting')
    return { erro: 'Aceite o pedido antes de chamar um entregador.', status: 400 };
  if (pedido.courierId) return { erro: 'Este pedido já tem entregador.', status: 409 };
  const existente = await chamadaDoPedido(orderId);
  if (existente && (existente.situacao === 'procurando' || existente.situacao === 'aceita'))
    return { chamada: existente };
  const delivery = (await readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', business.id))[0];
  const centro = delivery?.address?.center;
  if (!centro) return { erro: 'Cadastre o endereço da loja em Ajustes → Áreas de entrega.', status: 400 };
  const loja = { latitude: centro[0], longitude: centro[1] };
  const cliente =
    pedido.address?.latitude !== undefined && pedido.address?.longitude !== undefined
      ? { latitude: pedido.address.latitude, longitude: pedido.address.longitude }
      : undefined;
  const kmEntrega = cliente ? await kmDaRota(loja, cliente) : KM_SEM_ENDERECO;
  // Repasse pela configuração da Central (com adicional de noite e de chuva, se ligados).
  const config = await configDaRede();
  const chovendo = config.chuva.ligado
    ? await climaAgora(loja.latitude, loja.longitude)
        .then((clima) => clima?.tipo === 'chuva' || clima?.tipo === 'tempestade')
        .catch(() => false)
    : false;
  const repasse = existente?.repasseCentavos
    ? { centavos: existente.repasseCentavos, adicionais: existente.adicionais ?? [] }
    : repasseDaEntrega(kmEntrega, config, agora, chovendo);
  const base = { loja, kmEntrega, ofertas: existente?.ofertas ?? [] };
  const fila = await proximoElegivel({ ...base, ofertas: [] }, agora);
  const quando = new Date(agora).toISOString();
  const chamada: Chamada = {
    id: orderId,
    businessId: business.id,
    situacao: fila.length ? 'procurando' : 'sem_entregador',
    loja,
    cliente,
    kmEntrega,
    repasseCentavos: repasse.centavos,
    ...(repasse.adicionais.length ? { adicionais: repasse.adicionais } : {}),
    exigeCodigo: exigeCodigo(pedido),
    ofertas: fila.length ? [...base.ofertas, novaOferta(fila[0].id, fila[0].kmAteLoja, agora)] : base.ofertas,
    etapas: [],
    criadaEm: existente?.criadaEm ?? quando,
    atualizadaEm: quando
  };
  await mutateCollection<Chamada, true>(COLECAO_CHAMADAS, (itens) => ({
    items: [...itens.filter((item) => item.id !== orderId), chamada],
    result: true
  }));
  iniciarRelogio();
  if (chamada.situacao === 'procurando') avisarPorPush(chamada);
  return { chamada };
}

/** Recusa ou prazo vencido: passa ao próximo da fila; acabou a fila, a loja é avisada. */
async function passarAdiante(
  orderId: string,
  resposta: 'recusada' | 'expirada',
  entregadorId: string | null,
  agora: number
) {
  const chamada = await chamadaDoPedido(orderId);
  const aberta = chamada && ofertaAtual(chamada);
  if (!chamada || !aberta) return false;
  if (entregadorId && aberta.entregadorId !== entregadorId) return false;
  if (resposta === 'expirada' && Date.parse(aberta.expiraEm) > agora) return false;
  const fila = await proximoElegivel(chamada, agora);
  const quando = new Date(agora).toISOString();
  const mudou = await mutateCollection<Chamada, boolean>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === orderId);
    const atual = indice >= 0 ? itens[indice] : undefined;
    const ultima = atual && ofertaAtual(atual);
    // Alguém mexeu antes (aceitou, cancelou, outra recusa): nada a fazer.
    if (!atual || !ultima || ultima.entregadorId !== aberta.entregadorId || ultima.enviadaEm !== aberta.enviadaEm)
      return { items: itens, result: false };
    const ofertas = [...atual.ofertas.slice(0, -1), { ...ultima, resposta, respondidaEm: quando }];
    if (fila.length) ofertas.push(novaOferta(fila[0].id, fila[0].kmAteLoja, agora));
    const proxima: Chamada = {
      ...atual,
      ofertas,
      situacao: fila.length ? 'procurando' : 'sem_entregador',
      atualizadaEm: quando
    };
    const copia = [...itens];
    copia[indice] = proxima;
    return { items: copia, result: true };
  });
  if (mudou) {
    publishLiveEvent(chamada.businessId, 'orders');
    const atualizada = await chamadaDoPedido(orderId);
    if (atualizada?.situacao === 'procurando') avisarPorPush(atualizada);
  }
  return Boolean(mudou);
}

/** Notificação da oferta nova no celular (com o app fechado). Falhar aqui não atrapalha a distribuição. */
function avisarPorPush(chamada: Chamada) {
  const aberta = ofertaAtual(chamada);
  if (!aberta || !pushLigado()) return;
  void (async () => {
    const loja = await findOne<Business>('businesses', chamada.businessId);
    await avisarOfertaPorPush(aberta.entregadorId, {
      pedido: chamada.id,
      loja: loja?.name ?? 'Loja',
      repasseCentavos: chamada.repasseCentavos,
      segundos: OFERTA_SEGUNDOS
    });
  })().catch((erro) =>
    console.warn('[rede] notificação da oferta não saiu:', erro instanceof Error ? erro.message : erro)
  );
}

export const recusarOferta = (entregadorId: string, orderId: string, agora = Date.now()) =>
  passarAdiante(orderId, 'recusada', entregadorId, agora);

/** Vence as ofertas sem resposta (chamado a cada poucos segundos e a cada consulta). */
export async function processarPrazos(agora = Date.now()) {
  const chamadas = await readCollection<Chamada>(COLECAO_CHAMADAS);
  for (const chamada of chamadas) {
    const aberta = ofertaAtual(chamada);
    if (aberta && Date.parse(aberta.expiraEm) <= agora) await passarAdiante(chamada.id, 'expirada', null, agora);
  }
}

let relogio: ReturnType<typeof setInterval> | undefined;
function iniciarRelogio() {
  if (relogio) return;
  relogio = setInterval(() => void processarPrazos().catch(() => undefined), 3000);
  relogio.unref?.();
}

/**
 * Aceite: a oferta precisa estar aberta, no prazo e ser deste entregador; o pedido só recebe o entregador se ainda
 * não tiver um. Dois aceites ao mesmo tempo: só o primeiro vence.
 */
export async function aceitarOferta(
  entregador: { id: string; nome: string; telefone: string },
  orderId: string,
  agora = Date.now()
): Promise<{ chamada: Chamada } | { erro: string }> {
  const quando = new Date(agora).toISOString();
  const aceita = await mutateCollection<Chamada, Chamada | { erro: string }>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === orderId);
    const atual = indice >= 0 ? itens[indice] : undefined;
    const aberta = atual && ofertaAtual(atual);
    if (!atual || !aberta || aberta.entregadorId !== entregador.id)
      return { items: itens, result: { erro: 'Esta entrega já foi aceita ou não está mais disponível.' } };
    if (Date.parse(aberta.expiraEm) <= agora) return { items: itens, result: { erro: 'O tempo para aceitar acabou.' } };
    const proxima: Chamada = {
      ...atual,
      situacao: 'aceita',
      entregadorId: entregador.id,
      etapa: 'indo_loja',
      etapas: [{ etapa: 'indo_loja', em: quando }],
      aceitaEm: quando,
      codigo: atual.exigeCodigo ? gerarCodigo() : undefined,
      errosDeCodigo: 0,
      ofertas: [...atual.ofertas.slice(0, -1), { ...aberta, resposta: 'aceita', respondidaEm: quando }],
      atualizadaEm: quando
    };
    const copia = [...itens];
    copia[indice] = proxima;
    return { items: copia, result: proxima };
  });
  if (!aceita) return { erro: 'Esta entrega não está mais disponível.' };
  if ('erro' in aceita) return aceita;
  const pedido = await mutateCollection<StorefrontOrder, StorefrontOrder | null>('storefront-orders', (pedidos) => {
    const indice = pedidos.findIndex((item) => item.id === orderId);
    const atual = indice >= 0 ? pedidos[indice] : undefined;
    if (!atual || atual.courierId || atual.status === 'cancelled' || atual.status === 'finished')
      return { items: pedidos, result: null };
    const repasse = reais(aceita.repasseCentavos);
    const copia = [...pedidos];
    copia[indice] = {
      ...atual,
      deliveryMode: 'network',
      courierId: entregador.id,
      courierName: entregador.nome,
      courierPhone: entregador.telefone || undefined,
      courierAssignedAt: quando,
      courierPayout: repasse,
      platformMargin: Math.round((atual.deliveryFee - repasse) * 100) / 100,
      deliveryCode: aceita.codigo
    };
    return { items: copia, result: copia[indice] };
  });
  if (!pedido) {
    // A loja pôs outro entregador (ou cancelou) no meio do caminho: o aceite não vale.
    await mutateCollection<Chamada, true>(COLECAO_CHAMADAS, (itens) => ({
      items: itens.map((item) =>
        item.id === orderId && item.entregadorId === entregador.id
          ? { ...item, situacao: 'cancelada' as const, motivo: 'A loja já resolveu a entrega.', atualizadaEm: quando }
          : item
      ),
      result: true
    }));
    return { erro: 'Esta entrega já foi aceita ou não está mais disponível.' };
  }
  publishLiveEvent(aceita.businessId, 'orders');
  return { chamada: aceita };
}

/** Motivo de uma entrega tirada deste entregador, mostrado uma única vez. */
export async function avisoPara(entregadorId: string) {
  return mutateCollection<Chamada, string>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.avisoPendente && item.entregadorId === entregadorId);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = { ...itens[indice], avisoPendente: false };
    return { items: copia, result: itens[indice].motivo ?? 'A entrega foi cancelada.' };
  });
}

/** Entrega em andamento deste entregador (no máximo uma). */
export async function entregaAtiva(entregadorId: string) {
  const chamadas = await readCollection<Chamada>(COLECAO_CHAMADAS);
  return chamadas.find((item) => item.situacao === 'aceita' && item.entregadorId === entregadorId);
}

export async function ofertaPara(entregadorId: string) {
  const chamadas = await readCollection<Chamada>(COLECAO_CHAMADAS);
  for (const chamada of chamadas) {
    const aberta = ofertaAtual(chamada);
    if (aberta?.entregadorId === entregadorId) return { chamada, oferta: aberta };
  }
  return undefined;
}

/** O entregador avança uma etapa. Retirar põe o pedido "em rota"; entregar conclui (com o código, se exigido). */
export async function avancarEtapa(
  entregadorId: string,
  codigo: string | undefined,
  agora = Date.now(),
  /** QR (ou os 6 números) do check-in da loja, quando a loja usa o check-in. */
  checkin?: string
): Promise<{ chamada: Chamada } | { erro: string; status: number }> {
  const chamada = await entregaAtiva(entregadorId);
  if (!chamada?.etapa || chamada.etapa === 'entregue') return { erro: 'Nenhuma entrega em andamento.', status: 404 };
  const proxima = PROXIMA_ETAPA[chamada.etapa];
  const business = await findOne<Business>('businesses', chamada.businessId);
  if (!business) return { erro: 'Loja não encontrada.', status: 404 };
  // Check-in: com o QR da loja valendo, "cheguei na loja" só passa com o código dele (vencido, para de valer).
  if (proxima === 'na_loja') {
    const qr = await checkinDaLoja(chamada.businessId);
    if (qr && checkinValendo(qr, agora) && codigoLido(checkin ?? '') !== qr.codigo)
      return {
        erro: 'Leia o QR da loja ou digite os 6 números impressos embaixo dele.',
        status: 400
      };
  }
  if (proxima === 'entregue' && chamada.exigeCodigo) {
    if ((chamada.errosDeCodigo ?? 0) >= TENTATIVAS_DE_CODIGO)
      return { erro: 'Muitos códigos errados. Fale com a Central pelo botão de ajuda.', status: 429 };
    if ((codigo ?? '').trim() !== chamada.codigo) {
      await mutateCollection<Chamada, true>(COLECAO_CHAMADAS, (itens) => ({
        items: itens.map((item) =>
          item.id === chamada.id ? { ...item, errosDeCodigo: (item.errosDeCodigo ?? 0) + 1 } : item
        ),
        result: true
      }));
      return { erro: 'Código errado. Peça de novo ao cliente: são 4 números.', status: 400 };
    }
  }
  const quando = new Date(agora).toISOString();
  if (proxima === 'retirado' || proxima === 'entregue') {
    const status = proxima === 'retirado' ? 'delivery' : 'finished';
    const mudou = await changeOrderStatus(business, chamada.id, status, (pedido) => {
      if (pedido.courierId !== entregadorId || pedido.status === 'cancelled' || pedido.status === 'finished')
        return null;
      return proxima === 'entregue' ? { deliveredAt: quando } : {};
    });
    if (!mudou) return { erro: 'Este pedido mudou na loja. Atualize a tela.', status: 409 };
  }
  const atualizada = await mutateCollection<Chamada, Chamada>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === chamada.id);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = {
      ...itens[indice],
      etapa: proxima,
      etapas: [...itens[indice].etapas, { etapa: proxima, em: quando }],
      situacao: proxima === 'entregue' ? 'entregue' : 'aceita',
      entregueEm: proxima === 'entregue' ? quando : undefined,
      atualizadaEm: quando
    };
    return { items: copia, result: copia[indice] };
  });
  if (!atualizada) return { erro: 'Entrega não encontrada.', status: 404 };
  if (proxima === 'entregue') await forgetLocation(entregadorId);
  publishLiveEvent(chamada.businessId, 'orders');
  return { chamada: atualizada };
}

/** Pedido cancelado pela loja enquanto o entregador estava a caminho: a entrega dele acaba aqui. */
export async function conferirCancelamento(chamada: Chamada) {
  const pedido = await findOne<StorefrontOrder>('storefront-orders', chamada.id);
  if (pedido && pedido.status !== 'cancelled' && pedido.courierId === chamada.entregadorId) return chamada;
  const quando = new Date().toISOString();
  const motivo = pedido?.status === 'cancelled' ? 'A loja cancelou o pedido.' : 'A loja mudou o entregador.';
  await mutateCollection<Chamada, true>(COLECAO_CHAMADAS, (itens) => ({
    items: itens.map((item) =>
      item.id === chamada.id
        ? { ...item, situacao: 'cancelada' as const, motivo, avisoPendente: true, atualizadaEm: quando }
        : item
    ),
    result: true
  }));
  if (chamada.entregadorId) await forgetLocation(chamada.entregadorId);
  return { ...chamada, situacao: 'cancelada' as const, motivo };
}

/** A loja desiste da chamada: enquanto procura, ou com o entregador ainda sem o pedido na mão. */
export async function cancelarChamada(
  businessId: string,
  orderId: string
): Promise<{ ok: true } | { erro: string; status: number }> {
  const chamada = await chamadaDoPedido(orderId);
  if (!chamada || chamada.businessId !== businessId) return { erro: 'Nenhuma chamada para este pedido.', status: 404 };
  if (chamada.situacao === 'aceita' && chamada.etapa !== 'indo_loja' && chamada.etapa !== 'na_loja')
    return { erro: 'O entregador já saiu com o pedido.', status: 409 };
  const quando = new Date().toISOString();
  await mutateCollection<Chamada, true>(COLECAO_CHAMADAS, (itens) => ({
    items: itens.map((item) =>
      item.id === orderId
        ? {
            ...item,
            situacao: 'cancelada' as const,
            motivo: 'A loja cancelou a chamada.',
            avisoPendente: item.situacao === 'aceita',
            ofertas: item.ofertas.map((oferta) =>
              oferta.resposta ? oferta : { ...oferta, resposta: 'cancelada' as const, respondidaEm: quando }
            ),
            atualizadaEm: quando
          }
        : item
    ),
    result: true
  }));
  if (chamada.situacao === 'aceita') {
    await mutateCollection<StorefrontOrder, true>('storefront-orders', (pedidos) => ({
      items: pedidos.map((pedido) =>
        pedido.id === orderId && pedido.courierId === chamada.entregadorId
          ? {
              ...pedido,
              courierId: undefined,
              courierName: undefined,
              courierPhone: undefined,
              courierAssignedAt: undefined,
              courierPayout: undefined,
              platformMargin: 0,
              deliveryMode: 'own' as const,
              deliveryCode: undefined
            }
          : pedido
      ),
      result: true
    }));
    if (chamada.entregadorId) await forgetLocation(chamada.entregadorId);
  }
  publishLiveEvent(businessId, 'orders');
  return { ok: true };
}

/** Ficar online/offline. Offline apaga a posição (o envio para). */
export async function mudarPresenca(entregadorId: string, online: boolean) {
  await mutateCollection<PresencaRede, true>(COLECAO_PRESENCA, (itens) => ({
    items: [...itens.filter((item) => item.id !== entregadorId), { id: entregadorId, online }],
    result: true
  }));
}

/**
 * Posição do entregador: guardada só se ele estiver online ou com entrega em andamento. Com o pedido na mão, vai
 * também para o mapa do cliente (o mesmo do motoboy da loja).
 */
export async function guardarPosicao(
  entregadorId: string,
  ponto: Ponto,
  precisao: number | undefined,
  agora = Date.now()
) {
  const presenca = await findOne<PresencaRede>(COLECAO_PRESENCA, entregadorId);
  const ativa = await entregaAtiva(entregadorId);
  if (!presenca?.online && !ativa) return false;
  const em = new Date(agora).toISOString();
  await mutateCollection<PresencaRede, true>(COLECAO_PRESENCA, (itens) => ({
    items: [
      ...itens.filter((item) => item.id !== entregadorId),
      { id: entregadorId, online: Boolean(presenca?.online), ...ponto, precisao, em }
    ],
    result: true
  }));
  if (ativa && (ativa.etapa === 'retirado' || ativa.etapa === 'no_cliente')) {
    const local: CourierLocation = {
      id: entregadorId,
      businessId: ativa.businessId,
      courierId: entregadorId,
      ...ponto,
      accuracy: precisao,
      at: em
    };
    await mutateCollection<CourierLocation, true>(LOCATIONS, (itens) => ({
      items: [...itens.filter((item) => item.id !== entregadorId), local],
      result: true
    }));
  }
  return true;
}

export async function presencaDe(entregadorId: string) {
  return findOne<PresencaRede>(COLECAO_PRESENCA, entregadorId);
}

/** Entregas concluídas do entregador, da mais recente para a mais antiga. */
export async function entregasConcluidas(entregadorId: string) {
  const chamadas = await readCollection<Chamada>(COLECAO_CHAMADAS);
  return chamadas
    .filter((item) => item.situacao === 'entregue' && item.entregadorId === entregadorId)
    .sort((a, b) => (b.entregueEm ?? '').localeCompare(a.entregueEm ?? ''));
}

/** Quantos entregadores poderiam receber a oferta agora (para a loja saber antes de chamar). */
export async function quantosDisponiveis(loja: Ponto, kmEntrega: number, agora = Date.now()) {
  return (await proximoElegivel({ loja, kmEntrega, ofertas: [] }, agora, false)).length;
}

/* ---------- Central: operação ao vivo e ficha do entregador ---------- */

/** Entrega aceita sem avançar de etapa há este tempo: a Central vê como parada. */
export const PARADA_MS = 20 * 60_000;

/** O que está acontecendo na rede agora: quem está online, as chamadas abertas e as de hoje. */
export async function operacaoAoVivo(agora = Date.now()) {
  await processarPrazos(agora);
  const [chamadas, presencas, entregadores] = await Promise.all([
    readCollection<Chamada>(COLECAO_CHAMADAS),
    readCollection<PresencaRede>(COLECAO_PRESENCA),
    todosEntregadores()
  ]);
  const porId = new Map(entregadores.map((item) => [item.id, item]));
  const hoje = new Date(agora - 3 * 3_600_000).toISOString().slice(0, 10);
  const deHoje = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10) === hoje;
  const ativas = chamadas.filter((item) => item.situacao === 'procurando' || item.situacao === 'aceita');
  const ocupados = new Map(ativas.filter((item) => item.entregadorId).map((item) => [item.entregadorId!, item]));
  const online = presencas
    .filter((item) => item.online || ocupados.has(item.id))
    .map((item) => {
      const entregador = porId.get(item.id);
      const recente = Boolean(item.em && agora - Date.parse(item.em) < POSICAO_VALIDA_MS);
      return {
        id: item.id,
        nome: entregador?.nome ?? 'Entregador',
        veiculo: entregador?.veiculo,
        teste: Boolean(entregador?.contaGestor),
        latitude: recente ? item.latitude : undefined,
        longitude: recente ? item.longitude : undefined,
        em: item.em,
        ocupado: ocupados.has(item.id),
        etapa: ocupados.get(item.id)?.etapa
      };
    });
  const lojas = new Map<string, string>();
  for (const chamada of chamadas)
    if (!lojas.has(chamada.businessId))
      lojas.set(chamada.businessId, (await findOne<Business>('businesses', chamada.businessId))?.name ?? 'Loja');
  const lista = chamadas
    .filter((item) => ativas.includes(item) || deHoje(item.atualizadaEm))
    .sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm))
    .map((item) => {
      const ultima = item.ofertas[item.ofertas.length - 1];
      const ultimaEtapa = item.etapas[item.etapas.length - 1]?.em ?? item.aceitaEm ?? item.atualizadaEm;
      return {
        pedido: item.id,
        loja: lojas.get(item.businessId) ?? 'Loja',
        situacao: item.situacao,
        tentativas: item.ofertas.length,
        recusas: item.ofertas.filter((oferta) => oferta.resposta === 'recusada').length,
        expiraEm: item.situacao === 'procurando' ? ultima?.expiraEm : undefined,
        entregador: item.entregadorId ? porId.get(item.entregadorId)?.nome : undefined,
        etapa: item.etapa,
        kmEntrega: item.kmEntrega,
        repasseCentavos: item.repasseCentavos,
        parada: item.situacao === 'aceita' && agora - Date.parse(ultimaEtapa) > PARADA_MS,
        motivo: item.motivo,
        criadaEm: item.criadaEm,
        atualizadaEm: item.atualizadaEm
      };
    });
  return {
    resumo: {
      online: online.filter((item) => !item.ocupado).length,
      emEntrega: online.filter((item) => item.ocupado).length,
      procurando: lista.filter((item) => item.situacao === 'procurando').length,
      semEntregador: lista.filter((item) => item.situacao === 'sem_entregador').length,
      paradas: lista.filter((item) => item.parada).length,
      entreguesHoje: lista.filter((item) => item.situacao === 'entregue').length
    },
    online,
    chamadas: lista
  };
}

/**
 * Nota do entregador: média das notas das lojas (depois da entrega) e dos clientes (na avaliação do pedido), em todas
 * as entregas dele. Sem nenhuma nota, a média fica nula.
 */
export async function notaDoEntregador(entregadorId: string, chamadas?: Chamada[]) {
  const dele = (chamadas ?? (await readCollection<Chamada>(COLECAO_CHAMADAS))).filter(
    (item) => item.entregadorId === entregadorId && item.situacao === 'entregue'
  );
  const daLoja = dele.flatMap((item) => (item.notaDaLoja ? [item.notaDaLoja.nota] : []));
  const doCliente: number[] = [];
  for (const item of dele) {
    const pedido = await findOne<StorefrontOrder>('storefront-orders', item.id);
    if (pedido?.review?.entregador) doCliente.push(pedido.review.entregador);
  }
  const todas = [...daLoja, ...doCliente];
  return {
    media: todas.length ? Math.round((todas.reduce((soma, nota) => soma + nota, 0) / todas.length) * 10) / 10 : null,
    total: todas.length,
    lojas: daLoja.length,
    clientes: doCliente.length
  };
}

/** A loja avalia o entregador da rede depois da entrega, uma vez por pedido. */
export async function avaliarPelaLoja(
  businessId: string,
  pedidoId: string,
  nota: number,
  agora = Date.now()
): Promise<{ chamada: Chamada } | { erro: string; status: number }> {
  if (!Number.isInteger(nota) || nota < 1 || nota > 5) return { erro: 'Escolha de 1 a 5 estrelas.', status: 400 };
  let problema: { erro: string; status: number } | undefined;
  const atualizada = await mutateCollection<Chamada, Chamada>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === pedidoId && item.businessId === businessId);
    if (indice < 0) return null;
    if (itens[indice].situacao !== 'entregue') {
      problema = { erro: 'Avalie depois que a entrega terminar.', status: 409 };
      return null;
    }
    if (itens[indice].notaDaLoja) {
      problema = { erro: 'Este entregador já foi avaliado neste pedido.', status: 409 };
      return null;
    }
    const copia = [...itens];
    copia[indice] = { ...itens[indice], notaDaLoja: { nota, em: new Date(agora).toISOString() } };
    return { items: copia, result: copia[indice] };
  });
  if (problema) return problema;
  return atualizada ? { chamada: atualizada } : { erro: 'Entrega não encontrada.', status: 404 };
}

/** Números do entregador para a Central: entregas, ganhos, aceite das ofertas e última vez online. */
export async function fichaDoEntregador(entregadorId: string, agora = Date.now()) {
  const [chamadas, presenca] = await Promise.all([
    readCollection<Chamada>(COLECAO_CHAMADAS),
    findOne<PresencaRede>(COLECAO_PRESENCA, entregadorId)
  ]);
  const desde = agora - 30 * 86_400_000;
  const ofertas = chamadas.flatMap((item) =>
    item.ofertas.filter((oferta) => oferta.entregadorId === entregadorId && Date.parse(oferta.enviadaEm) >= desde)
  );
  const entregas = chamadas
    .filter((item) => item.entregadorId === entregadorId && item.situacao === 'entregue')
    .sort((a, b) => (b.entregueEm ?? '').localeCompare(a.entregueEm ?? ''));
  const do30 = entregas.filter((item) => Date.parse(item.entregueEm ?? '') >= desde);
  const respondidas = ofertas.filter((oferta) => oferta.resposta && oferta.resposta !== 'cancelada');
  const lojas = new Map<string, string>();
  for (const item of entregas.slice(0, 10))
    if (!lojas.has(item.businessId))
      lojas.set(item.businessId, (await findOne<Business>('businesses', item.businessId))?.name ?? 'Loja');
  return {
    online: Boolean(presenca?.online),
    vistoEm: presenca?.em,
    ultimos30: {
      entregas: do30.length,
      ganhosCentavos: do30.reduce((soma, item) => soma + item.repasseCentavos, 0),
      ofertas: ofertas.length,
      aceitas: ofertas.filter((oferta) => oferta.resposta === 'aceita').length,
      recusadas: ofertas.filter((oferta) => oferta.resposta === 'recusada').length,
      expiradas: ofertas.filter((oferta) => oferta.resposta === 'expirada').length,
      taxaDeAceite: respondidas.length
        ? Math.round((respondidas.filter((oferta) => oferta.resposta === 'aceita').length / respondidas.length) * 100)
        : null
    },
    totalDeEntregas: entregas.length,
    nota: await notaDoEntregador(entregadorId, chamadas),
    ultimas: entregas.slice(0, 10).map((item) => ({
      pedido: item.id,
      loja: lojas.get(item.businessId) ?? 'Loja',
      entregueEm: item.entregueEm,
      kmEntrega: item.kmEntrega,
      repasseCentavos: item.repasseCentavos
    }))
  };
}

/* ---------- cliente ausente ---------- */

/** "Cliente não atende": começa a contar os 10 minutos (no servidor, para valer igual para todos). */
export async function comecarEsperaDoCliente(
  entregadorId: string,
  agora = Date.now()
): Promise<{ chamada: Chamada } | { erro: string; status: number }> {
  const chamada = await entregaAtiva(entregadorId);
  if (!chamada || chamada.etapa !== 'no_cliente') return { erro: 'Marque "Cheguei no cliente" antes.', status: 409 };
  if (chamada.ausente) return { chamada };
  const quando = new Date(agora).toISOString();
  const atualizada = await mutateCollection<Chamada, Chamada>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === chamada.id);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = { ...itens[indice], ausente: { iniciadoEm: quando }, atualizadaEm: quando };
    return { items: copia, result: copia[indice] };
  });
  return atualizada ? { chamada: atualizada } : { erro: 'Entrega não encontrada.', status: 404 };
}

/**
 * Depois dos 10 minutos, a foto do local encerra a entrega como "cliente ausente": o entregador recebe a viagem e o
 * pedido volta para a loja (cancelado, com o motivo). A foto fica guardada com criptografia, como os documentos.
 */
export async function encerrarClienteAusente(
  entregadorId: string,
  foto: Buffer,
  ponto: Ponto | undefined,
  agora = Date.now(),
  /** "recusou": o cliente atendeu e não quis o pedido (sem a espera de 10 minutos). */
  tipo: 'ausente' | 'recusou' = 'ausente'
): Promise<{ chamada: Chamada } | { erro: string; status: number }> {
  const chamada = await entregaAtiva(entregadorId);
  if (tipo === 'recusou') {
    if (!chamada || chamada.etapa !== 'no_cliente') return { erro: 'Marque "Cheguei no cliente" antes.', status: 409 };
  } else {
    if (!chamada?.ausente || chamada.etapa !== 'no_cliente')
      return { erro: 'Toque em "Cliente não atende" e aguarde no endereço.', status: 409 };
    const falta = Date.parse(chamada.ausente.iniciadoEm) + ESPERA_CLIENTE_AUSENTE_MS - agora;
    if (falta > 0)
      return { erro: `Aguarde mais ${Math.ceil(falta / 60_000)} min no endereço antes da foto.`, status: 409 };
  }
  let distanciaM: number | undefined;
  if (chamada.cliente) {
    if (!ponto) return { erro: 'Ligue a localização para a foto valer.', status: 400 };
    distanciaM = Math.round(
      distanciaKm([ponto.latitude, ponto.longitude], [chamada.cliente.latitude, chamada.cliente.longitude]) * 1000
    );
    if (distanciaM > DISTANCIA_MAXIMA_AUSENTE_M)
      return { erro: `Você está a ${distanciaM} m do endereço. Tire a foto no local da entrega.`, status: 409 };
  }
  const business = await findOne<Business>('businesses', chamada.businessId);
  if (!business) return { erro: 'Loja não encontrada.', status: 404 };
  const fotoArquivo = await guardarDocumento(entregadorId, foto);
  const quando = new Date(agora).toISOString();
  const chegouEm = chamada.etapas.find((etapa) => etapa.etapa === 'no_cliente')?.em;
  const esperouDesde = chamada.ausente?.iniciadoEm ?? quando;
  const mudou = await changeOrderStatus(business, chamada.id, 'cancelled', (pedido) => {
    if (pedido.courierId !== entregadorId || pedido.status === 'cancelled' || pedido.status === 'finished') return null;
    return {
      cancelReason: 'other',
      cancelMessage:
        tipo === 'recusou'
          ? 'Cliente recusou o pedido na entrega: o entregador esteve no endereço e registrou uma foto.'
          : 'Cliente ausente: o entregador esteve no endereço, esperou 10 minutos e registrou uma foto.',
      clienteAusente: { chegouEm, esperouDesde, fotoEm: quando, ...(tipo === 'recusou' ? { tipo } : {}) }
    };
  });
  if (!mudou) return { erro: 'Este pedido mudou na loja. Atualize a tela.', status: 409 };
  const atualizada = await mutateCollection<Chamada, Chamada>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === chamada.id);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = {
      ...itens[indice],
      ausente: { iniciadoEm: esperouDesde, ...itens[indice].ausente, fotoArquivo, fotoEm: quando, distanciaM },
      resultado: tipo === 'recusou' ? 'cliente_recusou' : 'cliente_ausente',
      // Conta como entrega feita: o entregador recebe a viagem.
      situacao: 'entregue',
      etapa: 'entregue',
      etapas: [...itens[indice].etapas, { etapa: 'entregue', em: quando }],
      entregueEm: quando,
      atualizadaEm: quando
    };
    return { items: copia, result: copia[indice] };
  });
  if (!atualizada) return { erro: 'Entrega não encontrada.', status: 404 };
  await forgetLocation(entregadorId);
  publishLiveEvent(chamada.businessId, 'orders');
  return { chamada: atualizada };
}

/* ---------- contestação do cliente (atendimento) ---------- */

export type DecisaoDaContestacao = 'manter' | 'reembolso_ddq' | 'reembolso_debito';
/** Débito do entregador (pedido extraviado ou erro dele): abatido dos repasses na Fase 4. */
export type DebitoRede = {
  id: string;
  entregadorId: string;
  pedidoId: string;
  centavos: number;
  motivo: string;
  situacao: 'aberto' | 'quitado';
  criadoEm: string;
};
export const COLECAO_DEBITOS = 'rede-debitos';

/**
 * Provas da entrega para o atendimento decidir uma contestação: quando chegou, quanto esperou, a foto e a distância
 * do endereço. Com foto tirada perto do endereço, a recomendação é manter (o cliente não recebe de volta).
 */
export async function provasDaEntrega(pedidoId: string) {
  const [chamada, pedido] = await Promise.all([
    chamadaDoPedido(pedidoId),
    findOne<StorefrontOrder>('storefront-orders', pedidoId)
  ]);
  if (!chamada || !pedido?.clienteAusente) return null;
  const entregador = chamada.entregadorId
    ? (await todosEntregadores()).find((item) => item.id === chamada.entregadorId)
    : undefined;
  const distanciaM = chamada.ausente?.distanciaM;
  const comProvas =
    Boolean(chamada.ausente?.fotoArquivo) && distanciaM !== undefined && distanciaM <= DISTANCIA_MAXIMA_AUSENTE_M;
  return {
    pedido: pedidoId,
    numero: pedido.ticketNumber ?? pedido.orderNumber,
    cliente: pedido.customerName,
    total: pedido.total,
    entregador: entregador?.nome ?? 'Entregador',
    tipo: pedido.clienteAusente.tipo === 'recusou' ? ('recusou' as const) : ('ausente' as const),
    chegouEm: pedido.clienteAusente.chegouEm,
    esperouDesde: pedido.clienteAusente.tipo === 'recusou' ? undefined : pedido.clienteAusente.esperouDesde,
    fotoEm: pedido.clienteAusente.fotoEm,
    distanciaM,
    publicToken: pedido.publicToken,
    comProvas,
    recomendacao: (comProvas ? 'manter' : 'reembolso_ddq') as DecisaoDaContestacao,
    decisao: chamada.contestacao
  };
}

export async function decidirContestacao(
  pedidoId: string,
  decisao: DecisaoDaContestacao,
  por: string,
  agora = Date.now()
): Promise<
  { provas: Awaited<ReturnType<typeof provasDaEntrega>> } | { erro: string; status: number }
> {
  const provas = await provasDaEntrega(pedidoId);
  if (!provas) return { erro: 'Contestação não encontrada.', status: 404 };
  if (provas.decisao) return { erro: 'Esta contestação já foi decidida.', status: 409 };
  const quando = new Date(agora).toISOString();
  const chamada = await mutateCollection<Chamada, Chamada>(COLECAO_CHAMADAS, (itens) => {
    const indice = itens.findIndex((item) => item.id === pedidoId);
    if (indice < 0) return null;
    const copia = [...itens];
    copia[indice] = { ...itens[indice], contestacao: { decisao, por, em: quando }, atualizadaEm: quando };
    return { items: copia, result: copia[indice] };
  });
  if (!chamada) return { erro: 'Entrega não encontrada.', status: 404 };
  if (decisao === 'reembolso_debito' && chamada.entregadorId) {
    const debito: DebitoRede = {
      id: `${pedidoId}:contestacao`,
      entregadorId: chamada.entregadorId,
      pedidoId,
      centavos: Math.round(provas.total * 100),
      motivo: `Contestação do pedido #${provas.numero}: reembolso ao cliente por erro na entrega.`,
      situacao: 'aberto',
      criadoEm: quando
    };
    await mutateCollection<DebitoRede, true>(COLECAO_DEBITOS, (lista) => ({
      items: [...lista.filter((item) => item.id !== debito.id), debito],
      result: true
    }));
  }
  return { provas: await provasDaEntrega(pedidoId) };
}

/** Foto do cliente ausente (para o cliente no acompanhamento, a loja e a Central). */
export async function fotoDoClienteAusente(orderId: string) {
  const chamada = await chamadaDoPedido(orderId);
  if (!chamada?.entregadorId || !chamada.ausente?.fotoArquivo) return null;
  return lerDocumento(chamada.entregadorId, chamada.ausente.fotoArquivo);
}

/* ---------- chamada automática ---------- */

export const COLECAO_LOJAS_REDE = 'rede-lojas';
type LojaNaRede = { id: string; automatico: boolean; atualizadoEm: string };
/** Pedidos mais antigos que isso não são chamados sozinhos (evita chamar pedido esquecido de ontem). */
const AUTOMATICO_ATE_MS = 3 * 3_600_000;

/** A loja chama a rede sozinha? Começa ligado; a loja desliga no pedido. */
export async function chamadaAutomaticaLigada(businessId: string) {
  return (await findOne<LojaNaRede>(COLECAO_LOJAS_REDE, businessId))?.automatico ?? true;
}

export async function mudarChamadaAutomatica(businessId: string, automatico: boolean) {
  await mutateCollection<LojaNaRede, true>(COLECAO_LOJAS_REDE, (itens) => ({
    items: [
      ...itens.filter((item) => item.id !== businessId),
      { id: businessId, automatico, atualizadoEm: new Date().toISOString() }
    ],
    result: true
  }));
}

/**
 * Pedido de entrega que entrou em preparo (ou ficou pronto) sem entregador: chama a rede uma vez, sozinho. Se não
 * houver ninguém, a loja vê "Nenhum entregador disponível" e decide (tentar de novo, aguardar ou motoboy próprio).
 */
export async function chamarSozinho(businessId: string, agora = Date.now()) {
  if (!(await chamadaAutomaticaLigada(businessId))) return 0;
  const business = await findOne<Business>('businesses', businessId);
  if (!business) return 0;
  const pedidos = await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', businessId);
  let chamados = 0;
  for (const pedido of pedidos) {
    if (pedido.fulfillment !== 'delivery' || pedido.courierId) continue;
    if (pedido.status !== 'preparing' && pedido.status !== 'ready') continue;
    if (agora - Date.parse(pedido.createdAt) > AUTOMATICO_ATE_MS) continue;
    if (await chamadaDoPedido(pedido.id)) continue;
    const resultado = await chamarEntregador(business, pedido.id, agora);
    if ('chamada' in resultado) chamados += 1;
  }
  return chamados;
}

let automaticoLigado = false;
const pendentes = new Map<string, ReturnType<typeof setTimeout>>();
/** Liga a chamada automática: a cada mudança nos pedidos de uma loja, confere (agrupando avisos seguidos). */
export function iniciarChamadaAutomatica() {
  // Nos testes, a chamada automática é testada direto (chamarSozinho): sem relógio disparando no meio dos outros.
  if (automaticoLigado || process.env.VITEST) return;
  automaticoLigado = true;
  onAnyLiveEvent((businessId, evento) => {
    if (evento !== 'orders') return;
    clearTimeout(pendentes.get(businessId));
    const id = setTimeout(() => {
      pendentes.delete(businessId);
      void chamarSozinho(businessId).catch((erro) =>
        console.warn('[rede] chamada automática falhou:', erro instanceof Error ? erro.message : erro)
      );
    }, 1500);
    id.unref?.();
    pendentes.set(businessId, id);
  });
}
