import type { ConversaCarregada } from '../../components/chat/ConversaRede';
import type { EtapaEntrega } from '../../utils/despachoRede';
import type { EntregadorRede, Etapa, TipoDocumento } from '../../utils/redeEntregadores';

/** Acesso do app do entregador ao servidor, com a sessão própria dele (nunca a da loja). */

const CHAVE_TOKEN = 'ddq_rede_token';
const CHAVE_SESSAO_GESTOR = 'deliverydq_session';

export type Situacao = { entregador: EntregadorRede; falta: { etapa: Etapa; texto: string }[] };

export type OfertaNaTela = {
  pedido: string;
  loja: string;
  bairroCliente: string;
  kmAteLoja: number;
  kmEntrega: number;
  repasseCentavos: number;
  expiraEm: string;
  /** Hora do servidor na resposta: o relógio do celular pode estar adiantado ou atrasado. */
  agora: string;
};
export type EntregaNaTela = {
  pedido: string;
  numero?: number;
  etapa: EtapaEntrega;
  repasseCentavos: number;
  kmEntrega: number;
  exigeCodigo: boolean;
  /** A loja usa o check-in por QR: "cheguei na loja" pede o QR (ou os 6 números). */
  pedeCheckin?: boolean;
  loja: { nome: string; telefone: string; endereco: string; latitude: number; longitude: number };
  cliente?: { nome: string; telefone: string; endereco: string; latitude?: number; longitude?: number };
  itens: number;
  observacao?: string;
  /** Cliente não atende: quando começou a espera (hora do servidor). */
  ausente?: { iniciadoEm: string };
  /** Hora do servidor na resposta (o relógio do celular pode estar errado). */
  agora: string;
  cobranca: { pago: true } | { pago: false; valor: number; forma: string; trocoPara?: number };
};
export type Trabalho = {
  online: boolean;
  posicaoRecente: boolean;
  oferta?: OfertaNaTela;
  entrega?: EntregaNaTela;
  ganhos: { hoje: { entregas: number; centavos: number }; semana: { entregas: number; centavos: number } };
  aviso?: string;
  /** Mensagens novas nas conversas da entrega em andamento. */
  mensagensNaoLidas?: number;
};
export type Corrida = { pedido: string; loja: string; entregueEm: string; kmEntrega: number; repasseCentavos: number };

export class ErroApi extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const lerToken = () => {
  try {
    return window.localStorage.getItem(CHAVE_TOKEN) ?? '';
  } catch {
    return '';
  }
};
export const temSessao = () => Boolean(lerToken());
/** Sessão do entregador para o serviço nativo de localização (app Android). */
export const tokenDaSessao = () => lerToken();
export function guardarToken(token: string) {
  try {
    window.localStorage.setItem(CHAVE_TOKEN, token);
  } catch {
    /* armazenamento bloqueado: a sessão vale só enquanto a página estiver aberta */
  }
}
export function sair() {
  try {
    window.localStorage.removeItem(CHAVE_TOKEN);
  } catch {
    /* nada a apagar */
  }
}

/** Sessão do gestor neste navegador (mesmo endereço): usada só pelo atalho provisório de teste. */
export function tokenDoGestor() {
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE_SESSAO_GESTOR) ?? 'null') as { token?: string } | null;
    return typeof salvo?.token === 'string' ? salvo.token : '';
  } catch {
    return '';
  }
}

async function chamar<T>(metodo: string, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) {
  let resposta: Response;
  try {
    resposta = await fetch(`/api/rede${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'x-rede-token': lerToken(), ...cabecalhos },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
  } catch {
    throw new ErroApi('Sem conexão. Confira a internet e tente de novo.', 0);
  }
  if (resposta.status === 204) return undefined as T;
  const dados = (await resposta.json().catch(() => ({}))) as T & { message?: string };
  if (!resposta.ok) {
    if (resposta.status === 401 && caminho.startsWith('/eu')) sair();
    throw new ErroApi(dados.message ?? 'Algo deu errado. Tente de novo.', resposta.status);
  }
  return dados;
}

/** Login da conta do gestor (só para a equipe entrar no app). A sessão do gestor não fica guardada aqui. */
async function chamarAuth<T>(caminho: string, corpo: unknown) {
  let resposta: Response;
  try {
    resposta = await fetch(`/api/auth${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo)
    });
  } catch {
    throw new ErroApi('Sem conexão. Confira a internet e tente de novo.', 0);
  }
  const dados = (await resposta.json().catch(() => ({}))) as T & { message?: string };
  if (!resposta.ok) throw new ErroApi(dados.message ?? 'Não foi possível entrar.', resposta.status);
  return dados;
}

const comToken = async (promessa: Promise<Situacao & { token: string }>) => {
  const { token, ...resto } = await promessa;
  guardarToken(token);
  return resto as Situacao;
};

export const api = {
  criarConta: (dados: { nome: string; telefone: string; cpf: string; nascimento: string; senha: string }) =>
    comToken(chamar('POST', '/cadastro', dados)),
  entrar: (telefone: string, senha: string) => comToken(chamar('POST', '/entrar', { telefone, senha })),
  entrarComGestor: (sessao = tokenDoGestor()) =>
    comToken(chamar('POST', '/entrar-com-gestor', {}, { 'x-session-token': sessao })),
  /**
   * Equipe no app (sem botão público): e-mail e senha da conta do gestor. Com as duas etapas ligadas, devolve o
   * desafio para o código; senão, já entra.
   */
  entrarComEquipe: async (email: string, senha: string): Promise<Situacao | { desafio: string; aviso?: string }> => {
    const dados = await chamarAuth<{
      token?: string;
      twoFactorRequired?: boolean;
      challenge?: string;
      whatsappSent?: string;
    }>('/login', { email, password: senha });
    if (dados.twoFactorRequired && dados.challenge)
      return {
        desafio: dados.challenge,
        aviso: dados.whatsappSent ? `Mandamos o código para o WhatsApp ${dados.whatsappSent}.` : undefined
      };
    return api.entrarComGestor(dados.token ?? '');
  },
  confirmarCodigoDaEquipe: async (desafio: string, codigo: string) => {
    const dados = await chamarAuth<{ token: string }>('/login/two-factor', { challenge: desafio, code: codigo });
    return api.entrarComGestor(dados.token);
  },
  eu: () => chamar<Situacao>('GET', '/eu'),
  salvar: (dados: Record<string, unknown>) => chamar<Situacao>('PATCH', '/eu', dados),
  enviarDocumento: (tipo: TipoDocumento, imagem: string) =>
    chamar<Situacao>('POST', '/eu/documentos', { tipo, imagem }),
  enviarParaAnalise: () => chamar<Situacao>('POST', '/eu/enviar'),
  excluirConta: (senha: string) => chamar<void>('DELETE', '/eu', { senha }),
  trabalho: () => chamar<Trabalho>('GET', '/trabalho'),
  ficarOnline: (online: boolean) => chamar<{ online: boolean }>('POST', '/trabalho/online', { online }),
  posicao: (latitude: number, longitude: number, precisao?: number) =>
    chamar<{ guardada: boolean }>('POST', '/trabalho/posicao', { latitude, longitude, precisao }),
  aceitar: (pedido: string) =>
    chamar<{ entrega: EntregaNaTela }>('POST', `/trabalho/ofertas/${encodeURIComponent(pedido)}/aceitar`),
  recusar: (pedido: string) => chamar<void>('POST', `/trabalho/ofertas/${encodeURIComponent(pedido)}/recusar`),
  avancar: (codigo?: string, checkin?: string) =>
    chamar<{ entrega?: EntregaNaTela }>('POST', '/trabalho/entrega/avancar', { codigo, checkin }),
  corridas: () => chamar<{ corridas: Corrida[] }>('GET', '/trabalho/corridas'),
  nota: () => chamar<{ media: number | null; total: number }>('GET', '/trabalho/nota'),
  repasse: () =>
    chamar<{
      quarta: string;
      proxima: { liquidoCentavos: number; abatidoCentavos: number; acumula: boolean; entregas: number } | null;
      debitoAbertoCentavos: number;
      pausado: boolean;
      ultimos: { quarta: string; liquidoCentavos: number; abatidoCentavos: number; situacao: 'pago' | 'acumulado' }[];
    }>('GET', '/trabalho/repasse'),
  clienteNaoAtende: () => chamar<{ entrega: EntregaNaTela }>('POST', '/trabalho/entrega/ausente'),
  fotoDoClienteRecusou: (imagem: string, latitude?: number, longitude?: number) =>
    chamar<{ repasseCentavos: number }>('POST', '/trabalho/entrega/recusou/foto', { imagem, latitude, longitude }),
  fotoDoClienteAusente: (imagem: string, latitude?: number, longitude?: number) =>
    chamar<{ repasseCentavos: number }>('POST', '/trabalho/entrega/ausente/foto', { imagem, latitude, longitude }),
  // Conversas ficam em /api/rede-chat (o prefixo "/api/rede" + "-chat").
  conversas: (pedido: string, canal: string) =>
    chamar<{ conversas: ConversaCarregada[] }>(
      'GET',
      `-chat/entregador/${encodeURIComponent(pedido)}?canal=${encodeURIComponent(canal)}`
    ),
  enviarMensagem: (pedido: string, canal: string, texto: string) =>
    chamar<ConversaCarregada>('POST', `-chat/entregador/${encodeURIComponent(pedido)}/${canal}`, { texto }),
  clima: (lat: number, lng: number) =>
    chamar<{ clima: import('../../utils/climaDoEntregador').Clima | null }>(
      'GET',
      `/trabalho/clima?lat=${lat.toFixed(3)}&lng=${lng.toFixed(3)}`
    ),
  registrarPush: (token: string) => chamar<{ ligado: boolean }>('POST', '/trabalho/push', { token })
};
