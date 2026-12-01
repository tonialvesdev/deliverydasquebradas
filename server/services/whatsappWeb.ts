import { randomInt } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type { WhatsAppMessage } from '../../src/types';
import { dataDirectoryPath, mutateCollection, readCollection } from '../database/repository';
import { publishLiveEvent } from './liveEvents';
import { registrarQueda, resolverQueda } from './avisoWhatsappCaiu';
import { reportServerError } from './errorReports';
import { parseWebMessage, type WebMessage } from './whatsappWebMensagem';

/**
 * Conexão do WhatsApp pelo jeito do WhatsApp Web: a loja lê um QR Code ou digita um código de pareamento
 * no celular, e o servidor vira um "aparelho conectado" daquele número (biblioteca Baileys).
 *
 * Não é a API oficial: o WhatsApp pode bloquear números que enviam mensagens em massa por aqui. Por isso
 * os envios saem um de cada vez, com um intervalo curto entre eles, e a conexão oficial da Meta continua
 * disponível para quem preferir.
 *
 * A sessão (as chaves do aparelho conectado) fica em arquivos na pasta de dados, em whatsapp-web/<loja>.
 */

export type MetodoConexao = 'qr' | 'numero';

export type EstadoWeb = {
  status: 'desconectado' | 'iniciando' | 'qr' | 'codigo' | 'conectado' | 'reconectando' | 'expirado' | 'erro';
  metodo?: MetodoConexao;
  /** QR Code como imagem (data URL), para a tela mostrar. Muda a cada ~20 segundos. */
  qr?: string;
  /** Código de pareamento (8 caracteres) para digitar no celular. */
  codigo?: string;
  telefone?: string;
  nome?: string;
  mensagem?: string;
  atualizadoEm: string;
};

/** O que o serviço usa da biblioteca. Os testes trocam por um socket simulado. */
export interface SocketWeb {
  ev: { on: (evento: string, ouvinte: (dados: any) => void) => void };
  user?: { id?: string; name?: string; verifiedName?: string } | null;
  authState?: { creds?: { registered?: boolean } };
  requestPairingCode: (telefone: string) => Promise<string>;
  sendMessage: (jid: string, conteudo: { text: string }) => Promise<{ key?: { id?: string | null } } | undefined>;
  logout: () => Promise<void>;
  end: (erro?: Error) => void;
  signalRepository?: { lidMapping?: { getPNForLID?: (lid: string) => Promise<string | null> } };
}

export type FabricaSocket = (
  pasta: string,
  aoSalvarCredenciais: () => void
) => Promise<{
  socket: SocketWeb;
  baixarMidia: (mensagem: WebMessage) => Promise<Uint8Array<ArrayBuffer>>;
}>;

type Sessao = {
  businessId: string;
  socket: SocketWeb;
  baixarMidia: (mensagem: WebMessage) => Promise<Uint8Array<ArrayBuffer>>;
  estado: EstadoWeb;
  metodo: MetodoConexao;
  telefonePedido?: string;
  codigoPedido: boolean;
  conectouAlgumaVez: boolean;
  encerrada: boolean;
  tentativas: number;
};

const sessoes = new Map<string, Sessao>();
const estadosSemSessao = new Map<string, EstadoWeb>();

/** Conexão que caiu e está tentando voltar: se não voltar neste tempo, o dono é avisado. */
let esperaAntesDoAvisoMs = 5 * 60_000;
const avisosPendentes = new Map<string, ReturnType<typeof setTimeout>>();

/** Só para os testes: encurta a espera antes do aviso de queda. */
export function definirEsperaAntesDoAviso(ms: number) {
  esperaAntesDoAvisoMs = ms;
}

function cancelarAvisoPendente(businessId: string) {
  clearTimeout(avisosPendentes.get(businessId));
  avisosPendentes.delete(businessId);
}

function avisarSeNaoVoltar(businessId: string) {
  if (avisosPendentes.has(businessId)) return;
  const timer = setTimeout(() => {
    avisosPendentes.delete(businessId);
    // Ainda tentando (a sessão existe) e não conectou: avisa. Se a loja desconectou de propósito, não há sessão.
    if (sessoes.has(businessId) && estadoWeb(businessId).status !== 'conectado')
      void registrarQueda(businessId, 'sem-conexao');
  }, esperaAntesDoAvisoMs);
  timer.unref?.();
  avisosPendentes.set(businessId, timer);
}

/** Códigos de desconexão da biblioteca (DisconnectReason). */
const DESCONECTADO_NO_CELULAR = 401;
const REINICIAR = 515;
const SUBSTITUIDA = 440;
const QR_EXPIROU = 408;

const agora = () => new Date().toISOString();
const somenteDigitos = (valor: string) => valor.replace(/\D/g, '');
const pastaDaSessao = (businessId: string) =>
  path.join(dataDirectoryPath(), 'whatsapp-web', businessId.replace(/[^\w-]/g, ''));

// ---------------------------------------------------------------------------
// Socket real (Baileys), carregado só quando alguma loja usa esta conexão.
// ---------------------------------------------------------------------------

/** A biblioteca pede um "logger" no formato do pino; este não escreve nada. */
const loggerMudo = {
  level: 'silent',
  child() {
    return loggerMudo;
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {}
};

const fabricaBaileys: FabricaSocket = async (pasta, aoSalvarCredenciais) => {
  const baileys = await import('baileys');
  const { state, saveCreds } = await baileys.useMultiFileAuthState(pasta);
  // Versão atual do WhatsApp Web, lida do próprio site. A lista do repositório da biblioteca
  // (fetchLatestBaileysVersion) fica para trás, e o WhatsApp recusa versão velha com erro 405 antes do QR.
  const versao =
    (await baileys
      .fetchLatestWaWebVersion({})
      .then((resposta) => (resposta.isLatest ? resposta : null))
      .catch(() => null)) ?? (await baileys.fetchLatestBaileysVersion().catch(() => null));
  const socket = baileys.default({
    auth: { creds: state.creds, keys: baileys.makeCacheableSignalKeyStore(state.keys, loggerMudo as never) },
    ...(versao?.version ? { version: versao.version } : {}),
    browser: baileys.Browsers.windows('Chrome'),
    logger: loggerMudo as never,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    // Grupos, status, listas de transmissão e canais não são conversa de cliente.
    shouldIgnoreJid: (jid: string) =>
      Boolean(baileys.isJidGroup(jid) || baileys.isJidBroadcast(jid) || baileys.isJidNewsletter(jid)),
    getMessage: async () => undefined
  });
  socket.ev.on('creds.update', () => {
    void saveCreds().then(aoSalvarCredenciais, (erro: unknown) => reportServerError(erro, 'WhatsApp Web: credenciais'));
  });
  return {
    socket: socket as unknown as SocketWeb,
    baixarMidia: async (mensagem) => {
      const bytes = (await baileys.downloadMediaMessage(mensagem as never, 'buffer', {})) as Buffer;
      // Cópia num ArrayBuffer próprio: o Buffer da biblioteca pode ser um pedaço de um bloco compartilhado.
      const copia = new Uint8Array(new ArrayBuffer(bytes.byteLength));
      copia.set(bytes);
      return copia;
    }
  };
};

let fabrica: FabricaSocket = fabricaBaileys;

/** Só para os testes: troca a biblioteca por um socket simulado. */
export function usarFabricaDeSocket(nova: FabricaSocket | null) {
  fabrica = nova ?? fabricaBaileys;
}

// ---------------------------------------------------------------------------
// Estado e registro da conexão
// ---------------------------------------------------------------------------

function mudarEstado(sessao: Sessao, estado: Omit<EstadoWeb, 'atualizadoEm' | 'metodo'>) {
  sessao.estado = { ...estado, metodo: sessao.metodo, atualizadoEm: agora() };
  publishLiveEvent(sessao.businessId, 'whatsapp');
}

export function estadoWeb(businessId: string): EstadoWeb {
  return (
    sessoes.get(businessId)?.estado ??
    estadosSemSessao.get(businessId) ?? { status: 'desconectado', atualizadoEm: agora() }
  );
}

type Conexao = {
  id: string;
  businessId: string;
  provider?: 'meta' | 'web';
  businessAccountId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  encryptedAccessToken: string;
  createdAt: string;
  updatedAt: string;
};

async function registrarConexao(businessId: string, telefone: string, nome: string) {
  await mutateCollection<Conexao, true>('whatsapp-connections', (items) => {
    const anterior = items.find((item) => item.businessId === businessId);
    const conexao: Conexao = {
      id: businessId,
      businessId,
      provider: 'web',
      businessAccountId: '',
      phoneNumberId: '',
      displayPhoneNumber: telefone,
      verifiedName: nome,
      encryptedAccessToken: '',
      createdAt: anterior?.provider === 'web' ? anterior.createdAt : agora(),
      updatedAt: agora()
    };
    return { items: [...items.filter((item) => item.businessId !== businessId), conexao], result: true };
  });
}

async function removerConexao(businessId: string) {
  await mutateCollection<Conexao, true>('whatsapp-connections', (items) =>
    items.some((item) => item.businessId === businessId && item.provider === 'web')
      ? { items: items.filter((item) => !(item.businessId === businessId && item.provider === 'web')), result: true }
      : null
  );
}

function apagarSessaoSalva(businessId: string) {
  try {
    rmSync(pastaDaSessao(businessId), { recursive: true, force: true });
  } catch (erro) {
    reportServerError(erro, 'WhatsApp Web: apagar sessão');
  }
}

// ---------------------------------------------------------------------------
// Conectar, reconectar e desconectar
// ---------------------------------------------------------------------------

/**
 * Começa a conexão: QR Code (a tela mostra a imagem) ou número (a tela mostra o código de 8 letras para
 * digitar no celular, em Aparelhos conectados → Conectar com número de telefone).
 */
export async function iniciarConexaoWeb(businessId: string, metodo: MetodoConexao, telefone?: string) {
  const digitos = somenteDigitos(telefone ?? '');
  if (metodo === 'numero' && (digitos.length < 12 || digitos.length > 15))
    throw new Error('Informe o número do WhatsApp da loja com DDI e DDD, por exemplo 55 21 99999-9999.');
  await encerrarSessao(businessId);
  // Conexão nova do zero: uma sessão antiga pela metade faria o celular recusar o pareamento.
  apagarSessaoSalva(businessId);
  await abrirSessao(businessId, metodo, metodo === 'numero' ? digitos : undefined);
  return estadoWeb(businessId);
}

async function abrirSessao(businessId: string, metodo: MetodoConexao, telefonePedido?: string, anterior?: Sessao) {
  const sessaoBase: Sessao = {
    businessId,
    socket: null as unknown as SocketWeb,
    baixarMidia: async () => new Uint8Array(new ArrayBuffer(0)),
    estado: anterior?.conectouAlgumaVez
      ? {
          status: 'reconectando',
          metodo,
          telefone: anterior.estado.telefone,
          nome: anterior.estado.nome,
          atualizadoEm: agora()
        }
      : { status: 'iniciando', metodo, atualizadoEm: agora() },
    metodo,
    telefonePedido,
    codigoPedido: false,
    conectouAlgumaVez: anterior?.conectouAlgumaVez ?? false,
    encerrada: false,
    tentativas: anterior?.tentativas ?? 0
  };
  sessoes.set(businessId, sessaoBase);
  estadosSemSessao.delete(businessId);
  publishLiveEvent(businessId, 'whatsapp');
  let criado;
  try {
    criado = await fabrica(pastaDaSessao(businessId), () => undefined);
  } catch (erro) {
    // O app instalado no computador não leva a biblioteca: lá o WhatsApp fica conectado no servidor da nuvem.
    const semBiblioteca = /ERR_MODULE_NOT_FOUND|Cannot find (module|package) 'baileys'/.test(
      `${(erro as { code?: string }).code ?? ''} ${(erro as Error).message ?? ''}`
    );
    if (!semBiblioteca) reportServerError(erro, 'WhatsApp Web: iniciar');
    mudarEstado(sessaoBase, {
      status: 'erro',
      mensagem: semBiblioteca
        ? 'A conexão pelo QR Code ou pelo número funciona no sistema na nuvem. Neste modo "só neste computador", use a API oficial da Meta.'
        : 'Não foi possível iniciar a conexão com o WhatsApp agora. Tente de novo em instantes.'
    });
    return sessaoBase;
  }
  if (sessaoBase.encerrada) {
    criado.socket.end();
    return sessaoBase;
  }
  sessaoBase.socket = criado.socket;
  sessaoBase.baixarMidia = criado.baixarMidia;
  ouvir(sessaoBase);
  return sessaoBase;
}

function ouvir(sessao: Sessao) {
  const { socket } = sessao;
  socket.ev.on('connection.update', (dados) => {
    void aoMudarConexao(sessao, dados).catch((erro) => reportServerError(erro, 'WhatsApp Web: conexão'));
  });
  socket.ev.on('messages.upsert', (dados) => {
    void aoReceber(sessao, dados).catch((erro) => reportServerError(erro, 'WhatsApp Web: mensagem recebida'));
  });
}

async function aoMudarConexao(
  sessao: Sessao,
  dados: { connection?: string; qr?: string; lastDisconnect?: { error?: { output?: { statusCode?: number } } } }
) {
  if (sessao.encerrada || sessoes.get(sessao.businessId) !== sessao) return;
  if (dados.qr) {
    if (sessao.metodo === 'numero') {
      // A biblioteca só aceita pedir o código depois que o socket ficou pronto (primeiro QR).
      if (!sessao.codigoPedido && sessao.telefonePedido) {
        sessao.codigoPedido = true;
        try {
          const codigo = await sessao.socket.requestPairingCode(sessao.telefonePedido);
          const limpo = codigo.replace(/[^A-Z0-9]/gi, '').toUpperCase();
          mudarEstado(sessao, {
            status: 'codigo',
            codigo: limpo.length === 8 ? `${limpo.slice(0, 4)}-${limpo.slice(4)}` : limpo,
            telefone: sessao.telefonePedido
          });
        } catch (erro) {
          reportServerError(erro, 'WhatsApp Web: código de pareamento');
          mudarEstado(sessao, {
            status: 'erro',
            mensagem: 'O WhatsApp não gerou o código para este número. Confira o número e tente de novo.'
          });
        }
      }
    } else {
      mudarEstado(sessao, { status: 'qr', qr: await QRCode.toDataURL(dados.qr, { margin: 1, width: 264 }) });
    }
  }
  if (dados.connection === 'open') {
    const usuario = sessao.socket.user;
    const telefone = somenteDigitos(String(usuario?.id ?? '').split(/[:@]/)[0] ?? '');
    const nome = String(usuario?.verifiedName || usuario?.name || '');
    sessao.conectouAlgumaVez = true;
    sessao.tentativas = 0;
    await registrarConexao(sessao.businessId, telefone, nome);
    mudarEstado(sessao, { status: 'conectado', telefone, nome });
    cancelarAvisoPendente(sessao.businessId);
    await resolverQueda(sessao.businessId);
    return;
  }
  if (dados.connection === 'close') {
    const codigo = dados.lastDisconnect?.error?.output?.statusCode;
    if (codigo === DESCONECTADO_NO_CELULAR) {
      // Desconectado pelo celular (Aparelhos conectados → Desconectar): a sessão não vale mais.
      sessao.encerrada = true;
      sessoes.delete(sessao.businessId);
      apagarSessaoSalva(sessao.businessId);
      await removerConexao(sessao.businessId);
      estadosSemSessao.set(sessao.businessId, {
        status: 'desconectado',
        mensagem: 'O WhatsApp foi desconectado pelo celular. Conecte de novo para voltar a receber mensagens.',
        atualizadoEm: agora()
      });
      publishLiveEvent(sessao.businessId, 'whatsapp');
      cancelarAvisoPendente(sessao.businessId);
      await registrarQueda(sessao.businessId, 'celular');
      return;
    }
    if (codigo === SUBSTITUIDA) {
      // Outra conexão do mesmo aparelho assumiu (ex.: outro servidor com a mesma sessão): não briga com ela.
      sessao.encerrada = true;
      sessoes.delete(sessao.businessId);
      estadosSemSessao.set(sessao.businessId, {
        status: 'erro',
        mensagem: 'Esta conexão foi aberta em outro lugar. Conecte de novo aqui se quiser usar o Delivery das Quebradas.',
        atualizadoEm: agora()
      });
      publishLiveEvent(sessao.businessId, 'whatsapp');
      cancelarAvisoPendente(sessao.businessId);
      await registrarQueda(sessao.businessId, 'outro-lugar');
      return;
    }
    if (!sessao.conectouAlgumaVez && codigo !== REINICIAR) {
      // Ninguém leu o QR (ou digitou o código) a tempo.
      sessao.encerrada = true;
      sessoes.delete(sessao.businessId);
      estadosSemSessao.set(sessao.businessId, {
        status: 'expirado',
        metodo: sessao.metodo,
        mensagem:
          codigo === QR_EXPIROU
            ? 'O tempo para conectar acabou. Gere um novo QR Code ou código.'
            : 'A conexão não foi concluída. Tente de novo.',
        atualizadoEm: agora()
      });
      apagarSessaoSalva(sessao.businessId);
      publishLiveEvent(sessao.businessId, 'whatsapp');
      return;
    }
    // Queda de rede, reinício pedido pelo WhatsApp (logo depois de parear) ou servidor do WhatsApp fora:
    // reconecta sozinho, esperando mais a cada tentativa (até 1 minuto).
    sessao.encerrada = true;
    const espera = codigo === REINICIAR ? 0 : Math.min(60_000, 2_000 * 2 ** sessao.tentativas);
    if (sessao.conectouAlgumaVez) {
      mudarEstado(sessao, { status: 'reconectando', telefone: sessao.estado.telefone });
      // O reinício pedido logo depois de parear volta na hora; queda de verdade avisa se não voltar.
      if (codigo !== REINICIAR) avisarSeNaoVoltar(sessao.businessId);
    }
    setTimeout(() => {
      if (sessoes.get(sessao.businessId) !== sessao) return;
      void abrirSessao(sessao.businessId, sessao.metodo, sessao.telefonePedido, {
        ...sessao,
        tentativas: sessao.tentativas + 1
      }).then((nova) => {
        // O código já foi digitado: a sessão nova não pede outro.
        nova.codigoPedido = sessao.codigoPedido;
      });
    }, espera).unref?.();
  }
}

async function encerrarSessao(businessId: string) {
  const sessao = sessoes.get(businessId);
  if (!sessao) return;
  sessao.encerrada = true;
  sessoes.delete(businessId);
  try {
    sessao.socket?.end?.();
  } catch {
    // já estava fechada
  }
}

/** Desconecta de verdade: sai do aparelho conectado no celular e apaga a sessão guardada. */
export async function desconectarWeb(businessId: string) {
  const sessao = sessoes.get(businessId);
  if (sessao?.socket && sessao.estado.status === 'conectado') await sessao.socket.logout().catch(() => undefined);
  await encerrarSessao(businessId);
  apagarSessaoSalva(businessId);
  await removerConexao(businessId);
  cancelarAvisoPendente(businessId);
  await resolverQueda(businessId);
  estadosSemSessao.set(businessId, { status: 'desconectado', atualizadoEm: agora() });
  publishLiveEvent(businessId, 'whatsapp');
}

/** Só para a troca para a conexão oficial: para a sessão do WhatsApp Web sem mexer no registro da Meta. */
export async function pararWebAoTrocarDeConexao(businessId: string) {
  const sessao = sessoes.get(businessId);
  if (sessao?.socket && sessao.estado.status === 'conectado') await sessao.socket.logout().catch(() => undefined);
  await encerrarSessao(businessId);
  apagarSessaoSalva(businessId);
  estadosSemSessao.delete(businessId);
  cancelarAvisoPendente(businessId);
  await resolverQueda(businessId);
}

/** Ao subir o servidor: volta a conectar as lojas que usam o WhatsApp Web (a sessão está salva). */
export async function retomarConexoesWeb() {
  const conexoes = (await readCollection<Conexao>('whatsapp-connections')).filter((item) => item.provider === 'web');
  for (const conexao of conexoes) {
    if (sessoes.has(conexao.businessId)) continue;
    await abrirSessao(conexao.businessId, 'qr', undefined, {
      conectouAlgumaVez: true,
      tentativas: 0,
      estado: {
        status: 'reconectando',
        telefone: conexao.displayPhoneNumber,
        nome: conexao.verifiedName,
        atualizadoEm: agora()
      }
    } as Sessao);
  }
}

/** Só para os testes: fecha todas as sessões abertas. */
export async function encerrarTodasAsSessoesWeb() {
  for (const businessId of [...sessoes.keys()]) await encerrarSessao(businessId);
  for (const businessId of [...avisosPendentes.keys()]) cancelarAvisoPendente(businessId);
  estadosSemSessao.clear();
  botoesPendentes.clear();
  recebidasGuardadas.clear();
  filas.clear();
}

// ---------------------------------------------------------------------------
// Mensagens recebidas
// ---------------------------------------------------------------------------

/** Mensagens com áudio ou imagem guardadas por 1 hora: o atendente de IA baixa o áudio para transcrever. */
const recebidasGuardadas = new Map<string, { mensagem: WebMessage; ate: number }>();
const GUARDA_MS = 60 * 60_000;

function guardarRecebida(id: string, mensagem: WebMessage) {
  const momento = Date.now();
  for (const [chave, item] of recebidasGuardadas) if (item.ate < momento) recebidasGuardadas.delete(chave);
  if (recebidasGuardadas.size > 2_000) recebidasGuardadas.delete(recebidasGuardadas.keys().next().value!);
  recebidasGuardadas.set(id, { mensagem, ate: momento + GUARDA_MS });
}

/** Número de telefone de quem mandou. O WhatsApp pode identificar o contato por um código (LID) em vez do número. */
async function telefoneDoContato(sessao: Sessao, chave: WebMessage['key']) {
  const jid = String(chave?.remoteJid ?? '');
  const alternativo = String(chave?.remoteJidAlt ?? '');
  for (const candidato of [jid, alternativo])
    if (candidato.endsWith('@s.whatsapp.net')) return somenteDigitos(candidato.split('@')[0].split(':')[0]);
  if (jid.endsWith('@lid')) {
    const numero = await sessao.socket.signalRepository?.lidMapping?.getPNForLID?.(jid).catch(() => null);
    if (numero) return somenteDigitos(numero.split('@')[0].split(':')[0]);
  }
  return '';
}

async function aoReceber(sessao: Sessao, dados: { type?: string; messages?: WebMessage[] }) {
  if (dados.type !== 'notify' || !Array.isArray(dados.messages)) return;
  const recebidas: WhatsAppMessage[] = [];
  const enviadasPeloCelular: WhatsAppMessage[] = [];
  for (const mensagem of dados.messages) {
    const id = mensagem.key?.id;
    if (!id || !mensagem.message) continue;
    const contato = await telefoneDoContato(sessao, mensagem.key);
    if (!contato) continue;
    const conteudo = parseWebMessage(mensagem.message);
    if (!conteudo) continue;
    const criadaEm = new Date(Number(mensagem.messageTimestamp ?? 0) * 1000 || Date.now()).toISOString();
    if (mensagem.key?.fromMe) {
      // Mensagem que a equipe mandou pelo próprio celular: entra na conversa, sem resposta da IA.
      enviadasPeloCelular.push({
        id: `web-${id}`,
        businessId: sessao.businessId,
        providerId: id,
        direction: 'outgoing',
        from: 'business',
        to: contato,
        // A loja mandou pelo celular: "Figurinha enviada pelo cliente" vira "Figurinha enviada".
        text: conteudo.text.replace(/ (enviad[ao]) pelo cliente$/, ' $1'),
        status: 'sent',
        createdAt: criadaEm
      });
      continue;
    }
    if (conteudo.kind === 'audio' || conteudo.kind === 'media' || conteudo.mediaId) guardarRecebida(id, mensagem);
    const botao = conteudo.kind === 'text' ? respostaDeBotao(sessao.businessId, contato, conteudo.text) : null;
    recebidas.push({
      ...conteudo,
      ...(botao ? { kind: 'button' as const, replyId: botao } : {}),
      ...(conteudo.kind === 'audio' || conteudo.mediaId ? { mediaId: id } : {}),
      id: `web-${id}`,
      businessId: sessao.businessId,
      providerId: id,
      direction: 'incoming',
      from: contato,
      to: sessao.estado.telefone || 'business',
      contactName: mensagem.pushName ? String(mensagem.pushName).slice(0, 80) : undefined,
      status: 'received',
      createdAt: criadaEm
    });
  }
  if (enviadasPeloCelular.length) {
    const novas = await mutateCollection<WhatsAppMessage, number>('whatsapp-messages', (items) => {
      const conhecidas = new Set(items.map((item) => item.providerId));
      const adicionar = enviadasPeloCelular.filter((item) => !conhecidas.has(item.providerId));
      return adicionar.length ? { items: [...items, ...adicionar], result: adicionar.length } : null;
    });
    if (novas) publishLiveEvent(sessao.businessId, 'whatsapp');
  }
  if (!recebidas.length) return;
  // Import tardio: o caminho comum depende das automações, que dependem do envio (este arquivo).
  const { gravarRecebidas, confirmarDescadastros } = await import('./whatsappRecebidas');
  const origem =
    process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    process.env.VITE_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    '';
  const novas = await gravarRecebidas(recebidas, origem);
  await confirmarDescadastros(novas);
}

/** Baixa o áudio ou a imagem de uma mensagem recebida (para o atendente de IA transcrever o áudio). */
export async function baixarMidiaWeb(businessId: string, mediaId: string, maxBytes: number) {
  const guardada = recebidasGuardadas.get(mediaId);
  const sessao = sessoes.get(businessId);
  if (!guardada || !sessao) throw new Error('O arquivo desta mensagem não está mais disponível.');
  const bytes = await sessao.baixarMidia(guardada.mensagem);
  if (bytes.byteLength > maxBytes) throw new Error('Arquivo grande demais.');
  const tipo =
    guardada.mensagem.message?.audioMessage?.mimetype ||
    guardada.mensagem.message?.imageMessage?.mimetype ||
    'application/octet-stream';
  return { bytes, mimeType: String(tipo) };
}

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------

/** Envios de cada loja saem um de cada vez, com 1,5 a 4 segundos entre eles: rajadas aumentam o risco de bloqueio. */
const filas = new Map<string, Promise<unknown>>();
const ultimoEnvio = new Map<string, number>();
let intervaloMinimoMs = 1_500;
let intervaloMaximoMs = 4_000;

/** Só para os testes: sem espera entre envios. */
export function definirIntervaloEntreEnvios(minimo: number, maximo: number) {
  intervaloMinimoMs = minimo;
  intervaloMaximoMs = maximo;
}

function naFila<T>(businessId: string, tarefa: () => Promise<T>): Promise<T> {
  const anterior = filas.get(businessId) ?? Promise.resolve();
  const proxima = anterior
    .catch(() => undefined)
    .then(async () => {
      const desde = Date.now() - (ultimoEnvio.get(businessId) ?? 0);
      const intervalo =
        intervaloMaximoMs > 0 ? randomInt(intervaloMinimoMs, Math.max(intervaloMinimoMs + 1, intervaloMaximoMs)) : 0;
      if (desde < intervalo) await new Promise((resolve) => setTimeout(resolve, intervalo - desde));
      try {
        return await tarefa();
      } finally {
        ultimoEnvio.set(businessId, Date.now());
      }
    });
  filas.set(businessId, proxima);
  return proxima;
}

function sessaoConectada(businessId: string) {
  const sessao = sessoes.get(businessId);
  if (!sessao || sessao.estado.status !== 'conectado')
    throw new Error(
      sessao?.estado.status === 'reconectando'
        ? 'O WhatsApp está reconectando. Tente de novo em alguns segundos.'
        : 'O WhatsApp da loja não está conectado. Conecte de novo na tela do WhatsApp.'
    );
  return sessao;
}

export async function enviarTextoWeb(businessId: string, para: string, texto: string) {
  const numero = somenteDigitos(para);
  if (numero.length < 10 || numero.length > 15) throw new Error('Número de WhatsApp inválido.');
  return naFila(businessId, async () => {
    const sessao = sessaoConectada(businessId);
    const enviada = await sessao.socket.sendMessage(`${numero}@s.whatsapp.net`, { text: texto });
    const id = enviada?.key?.id;
    if (!id) throw new Error('O WhatsApp não confirmou o envio da mensagem.');
    return id;
  });
}

/**
 * Botões de resposta não funcionam de forma confiável fora da API oficial: vão como lista numerada, e o
 * cliente responde com o número (ou o texto do botão). A resposta volta como se fosse o toque no botão.
 */
const botoesPendentes = new Map<string, { botoes: { id: string; title: string }[]; ate: number }>();
const BOTOES_MS = 24 * 60 * 60_000;

export async function enviarBotoesWeb(
  businessId: string,
  para: string,
  texto: string,
  botoes: { id: string; title: string }[]
) {
  const lista = botoes.map((botao, indice) => `${indice + 1}. ${botao.title}`).join('\n');
  const id = await enviarTextoWeb(businessId, para, `${texto}\n\nResponda com o número:\n${lista}`);
  botoesPendentes.set(`${businessId}:${somenteDigitos(para)}`, { botoes, ate: Date.now() + BOTOES_MS });
  return id;
}

const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .trim();

/** "1", "2", "3" ou o texto exato de um botão enviado há menos de 24 horas a este contato. */
function respostaDeBotao(businessId: string, contato: string, texto: string) {
  const chave = `${businessId}:${contato}`;
  const pendente = botoesPendentes.get(chave);
  if (!pendente) return null;
  if (pendente.ate < Date.now()) {
    botoesPendentes.delete(chave);
    return null;
  }
  const resposta = normalizar(texto);
  const numero = Number(resposta);
  const escolhido = Number.isInteger(numero)
    ? pendente.botoes[numero - 1]
    : pendente.botoes.find((botao) => normalizar(botao.title) === resposta);
  if (!escolhido) return null;
  botoesPendentes.delete(chave);
  return escolhido.id;
}
