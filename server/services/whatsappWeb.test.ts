import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WhatsAppMessage } from '../../src/types';
import { parseWebMessage } from './whatsappWebMensagem';

/** Conexão pelo jeito do WhatsApp Web, com um "celular" simulado no lugar da biblioteca. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
const fetchOriginal = globalThis.fetch;
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;
let encerrarSessoes: (() => Promise<void>) | undefined;

/** Socket simulado: guarda os ouvintes, registra os envios e deixa o teste disparar eventos. */
class SocketSimulado {
  ouvintes = new Map<string, ((dados: any) => void)[]>();
  enviadas: { jid: string; texto: string }[] = [];
  user: { id: string; name?: string } | null = null;
  requestPairingCode = vi.fn(async (_telefone: string) => 'ABCD1234');
  logout = vi.fn(async () => undefined);
  end = vi.fn();
  signalRepository = {
    lidMapping: {
      getPNForLID: vi.fn(async (lid: string) => (lid === '999@lid' ? '5531977776666@s.whatsapp.net' : null))
    }
  };
  ev = {
    on: (evento: string, ouvinte: (dados: any) => void) => {
      this.ouvintes.set(evento, [...(this.ouvintes.get(evento) ?? []), ouvinte]);
    }
  };
  sendMessage = vi.fn(async (jid: string, conteudo: { text: string }) => {
    this.enviadas.push({ jid, texto: conteudo.text });
    return { key: { id: `ENVIADA-${this.enviadas.length}` } };
  });
  emitir(evento: string, dados: unknown) {
    for (const ouvinte of this.ouvintes.get(evento) ?? []) ouvinte(dados);
  }
}

let sockets: SocketSimulado[] = [];
const ultimo = () => sockets.at(-1)!;
const esperar = async (condicao: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await condicao()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('a condição não aconteceu a tempo');
};

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const web = await import('./whatsappWeb');
  encerrarSessoes = web.encerrarTodasAsSessoesWeb;
  web.definirIntervaloEntreEnvios(0, 0);
  web.usarFabricaDeSocket(async () => {
    const socket = new SocketSimulado();
    sockets.push(socket);
    return { socket, baixarMidia: async () => new Uint8Array(new ArrayBuffer(3)) };
  });
  const { createApp } = await import('../app');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, sessao?: string) => {
    const resposta = await fetchOriginal(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(sessao ? { 'x-session-token': sessao } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    return { status: resposta.status, corpo: (await resposta.json().catch(() => null)) as Record<string, any> };
  };
  const cadastro = await chamar('POST', '/api/auth/register', {
    name: 'Dona',
    email: 'dona@loja.com',
    password: 'senha-forte-123',
    businessName: 'Pizzaria'
  });
  const token = cadastro.corpo.token as string;
  const businessId = cadastro.corpo.user.businessId as string;
  const status = async () => (await chamar('GET', '/api/whatsapp/status', undefined, token)).corpo;
  const mensagens = async () =>
    (await chamar('GET', '/api/whatsapp/messages', undefined, token)).corpo as unknown as WhatsAppMessage[];
  /** Conecta por QR Code e "lê" o QR no celular simulado. */
  const conectar = async () => {
    expect((await chamar('POST', '/api/whatsapp/web/start', { metodo: 'qr' }, token)).status).toBe(200);
    ultimo().user = { id: '5521999990000:7@s.whatsapp.net', name: 'Pizzaria Bella' };
    ultimo().emitir('connection.update', { connection: 'open' });
    await esperar(async () => (await status()).web?.status === 'conectado');
  };
  return { chamar, token, businessId, status, mensagens, conectar, repositorio, web };
}

const recebida = (id: string, de: string, conteudo: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  type: 'notify',
  messages: [
    {
      key: { id, remoteJid: de, fromMe: false, ...extra },
      pushName: 'Bruno',
      messageTimestamp: Math.floor(Date.now() / 1000),
      message: conteudo
    }
  ]
});

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-wa-web-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
  process.env.PUBLIC_APP_URL = 'https://app.exemplo.com';
  process.env.ATENDENTE_IA = '0';
  delete process.env.ANTHROPIC_API_KEY;
  sockets = [];
});

afterEach(async () => {
  await encerrarSessoes?.();
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  process.env = { ...ambienteOriginal };
  rmSync(pasta, { recursive: true, force: true });
});

describe('conectar pelo QR Code', () => {
  it('mostra o QR como imagem e, lido no celular, a loja fica conectada pelo WhatsApp Web', async () => {
    const { chamar, token, status } = await iniciar();
    const inicio = await chamar('POST', '/api/whatsapp/web/start', { metodo: 'qr' }, token);
    expect(inicio.status).toBe(200);
    expect(inicio.corpo.configured).toBe(false);

    ultimo().emitir('connection.update', { qr: '2@codigo-do-qr' });
    await esperar(async () => (await status()).web?.status === 'qr');
    expect((await status()).web.qr).toMatch(/^data:image\/png;base64,/);

    ultimo().user = { id: '5521999990000:7@s.whatsapp.net', name: 'Pizzaria Bella' };
    ultimo().emitir('connection.update', { connection: 'open' });
    await esperar(async () => (await status()).configured === true);
    const conectado = await status();
    expect(conectado.provider).toBe('web');
    expect(conectado.displayPhoneNumber).toBe('5521999990000');
    expect(conectado.verifiedName).toBe('Pizzaria Bella');
    expect(conectado.web.status).toBe('conectado');
  });

  it('QR que ninguém leu expira e a loja continua desconectada', async () => {
    const { chamar, token, status } = await iniciar();
    await chamar('POST', '/api/whatsapp/web/start', { metodo: 'qr' }, token);
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 408 } } }
    });
    await esperar(async () => (await status()).web?.status === 'expirado');
    expect((await status()).configured).toBe(false);
  });

  it('só quem cuida das configurações conecta, e com login', async () => {
    const { chamar } = await iniciar();
    expect((await chamar('POST', '/api/whatsapp/web/start', { metodo: 'qr' })).status).toBe(401);
  });
});

describe('sem a biblioteca (app instalado no modo "só neste computador")', () => {
  it('avisa que a conexão por QR Code é do sistema na nuvem', async () => {
    const { chamar, token, status, web } = await iniciar();
    web.usarFabricaDeSocket(async () => {
      throw Object.assign(new Error("Cannot find package 'baileys'"), { code: 'ERR_MODULE_NOT_FOUND' });
    });
    await chamar('POST', '/api/whatsapp/web/start', { metodo: 'qr' }, token);
    await esperar(async () => (await status()).web?.status === 'erro');
    expect((await status()).web.mensagem).toMatch(/nuvem/);
  });
});

describe('conectar pelo número', () => {
  it('exige DDI e DDD e devolve o código de 8 letras para digitar no celular', async () => {
    const { chamar, token, status } = await iniciar();
    const semDdi = await chamar(
      'POST',
      '/api/whatsapp/web/start',
      { metodo: 'numero', telefone: '(21) 99999-0000' },
      token
    );
    expect(semDdi.status).toBe(400);
    expect(semDdi.corpo.message).toMatch(/DDI e DDD/);

    await chamar('POST', '/api/whatsapp/web/start', { metodo: 'numero', telefone: '+55 (21) 99999-0000' }, token);
    ultimo().emitir('connection.update', { qr: '2@pronto' });
    await esperar(async () => (await status()).web?.status === 'codigo');
    expect(ultimo().requestPairingCode).toHaveBeenCalledWith('5521999990000');
    expect((await status()).web.codigo).toBe('ABCD-1234');
    // Novos QRs (a biblioteca continua gerando) não pedem outro código.
    ultimo().emitir('connection.update', { qr: '2@outro' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ultimo().requestPairingCode).toHaveBeenCalledTimes(1);
  });

  it('depois de parear, o WhatsApp pede para reiniciar: a conexão volta sozinha sem pedir código de novo', async () => {
    const { chamar, token, status } = await iniciar();
    await chamar('POST', '/api/whatsapp/web/start', { metodo: 'numero', telefone: '5521999990000' }, token);
    ultimo().emitir('connection.update', { qr: '2@pronto' });
    await esperar(async () => (await status()).web?.status === 'codigo');
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 515 } } }
    });
    await esperar(() => sockets.length === 2);
    ultimo().emitir('connection.update', { qr: '2@de-novo' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ultimo().requestPairingCode).not.toHaveBeenCalled();
    ultimo().user = { id: '5521999990000@s.whatsapp.net' };
    ultimo().emitir('connection.update', { connection: 'open' });
    await esperar(async () => (await status()).configured === true);
  });
});

describe('mensagens pelo WhatsApp Web', () => {
  it('envia pelo painel e grava a mensagem com o identificador do WhatsApp', async () => {
    const { chamar, token, conectar, mensagens } = await iniciar();
    await conectar();
    const envio = await chamar(
      'POST',
      '/api/whatsapp/messages',
      { to: '5511988887777', text: 'Seu pedido saiu!' },
      token
    );
    expect(envio.status).toBe(201);
    expect(ultimo().enviadas).toEqual([{ jid: '5511988887777@s.whatsapp.net', texto: 'Seu pedido saiu!' }]);
    expect((await mensagens()).at(-1)).toMatchObject({ providerId: 'ENVIADA-1', direction: 'outgoing' });
  });

  it('recebe texto, acha o número de quem usa código (LID) e ignora grupos', async () => {
    const { conectar, mensagens } = await iniciar();
    await conectar();
    ultimo().emitir(
      'messages.upsert',
      recebida('M1', '5511988887777@s.whatsapp.net', { conversation: 'Oi, tem pizza?' })
    );
    ultimo().emitir(
      'messages.upsert',
      recebida('M2', '123@lid', { conversation: 'Por código' }, { remoteJidAlt: '5521911112222@s.whatsapp.net' })
    );
    ultimo().emitir('messages.upsert', recebida('M3', '999@lid', { extendedTextMessage: { text: 'Sem alternativo' } }));
    ultimo().emitir('messages.upsert', recebida('M4', '1203630@g.us', { conversation: 'Grupo' }));
    await esperar(async () => (await mensagens()).filter((item) => item.direction === 'incoming').length === 3);
    const recebidas = (await mensagens()).filter((item) => item.direction === 'incoming');
    expect(recebidas.map((item) => [item.from, item.text])).toEqual([
      ['5511988887777', 'Oi, tem pizza?'],
      ['5521911112222', 'Por código'],
      ['5531977776666', 'Sem alternativo']
    ]);
    expect(recebidas[0].contactName).toBe('Bruno');
  });

  it('a mesma mensagem duas vezes entra uma vez só; a enviada pelo celular da loja entra como enviada', async () => {
    const { conectar, mensagens } = await iniciar();
    await conectar();
    const evento = recebida('DUP', '5511988887777@s.whatsapp.net', { conversation: 'Oi' });
    ultimo().emitir('messages.upsert', evento);
    ultimo().emitir('messages.upsert', evento);
    ultimo().emitir(
      'messages.upsert',
      recebida('EU', '5511988887777@s.whatsapp.net', { conversation: 'Respondi pelo celular' }, { fromMe: true })
    );
    await esperar(async () => (await mensagens()).length === 2);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const lista = await mensagens();
    expect(lista.filter((item) => item.providerId === 'DUP')).toHaveLength(1);
    expect(lista.find((item) => item.providerId === 'EU')).toMatchObject({
      direction: 'outgoing',
      to: '5511988887777'
    });
  });

  it('botões viram lista numerada e a resposta "2" volta como o toque no botão', async () => {
    const { conectar, mensagens, businessId } = await iniciar();
    await conectar();
    const { sendWhatsAppButtons } = await import('./whatsapp');
    await sendWhatsAppButtons(businessId, '5511988887777', 'Confirma o pedido?', [
      { id: 'confirmar:1', title: 'Confirmar' },
      { id: 'cancelar:1', title: 'Cancelar' }
    ]);
    expect(ultimo().enviadas[0].texto).toContain('1. Confirmar\n2. Cancelar');
    ultimo().emitir('messages.upsert', recebida('B1', '5511988887777@s.whatsapp.net', { conversation: ' 2 ' }));
    await esperar(async () => (await mensagens()).some((item) => item.providerId === 'B1'));
    expect((await mensagens()).find((item) => item.providerId === 'B1')).toMatchObject({
      kind: 'button',
      replyId: 'cancelar:1'
    });
  });

  it('sem janela de 24 horas: o aviso sai como texto; modelos ficam só na oficial', async () => {
    const { conectar, businessId } = await iniciar();
    await conectar();
    const { windowOpen } = await import('./orderNotices');
    expect(await windowOpen(businessId, '5511900000000', Date.now())).toBe(true);
    const { sendWhatsAppTemplate } = await import('./whatsapp');
    await expect(
      sendWhatsAppTemplate(businessId, '5511900000000', { name: 'x', language: 'pt_BR', parameters: [] })
    ).rejects.toThrow(/oficial/);
  });

  it('áudio recebido fica disponível para o atendente baixar', async () => {
    const { conectar, mensagens, businessId } = await iniciar();
    await conectar();
    ultimo().emitir(
      'messages.upsert',
      recebida('A1', '5511988887777@s.whatsapp.net', { audioMessage: { mimetype: 'audio/ogg' } })
    );
    await esperar(async () => (await mensagens()).some((item) => item.providerId === 'A1'));
    const audio = (await mensagens()).find((item) => item.providerId === 'A1')!;
    expect(audio).toMatchObject({ kind: 'audio', mediaId: 'A1' });
    const { downloadWhatsAppMedia } = await import('./whatsapp');
    const arquivo = await downloadWhatsAppMedia(businessId, 'A1', 1_000);
    expect(arquivo).toMatchObject({ mimeType: 'audio/ogg' });
    expect(arquivo.bytes.byteLength).toBe(3);
  });
});

describe('mensagens da própria loja (enviadas pelo celular)', () => {
  it('figurinha enviada pela loja não aparece como "enviada pelo cliente"', async () => {
    const { conectar, mensagens } = await iniciar();
    await conectar();
    ultimo().emitir(
      'messages.upsert',
      recebida('FIG', '5511988887777@s.whatsapp.net', { stickerMessage: {} }, { fromMe: true })
    );
    await esperar(async () => (await mensagens()).some((item) => item.providerId === 'FIG'));
    expect((await mensagens()).find((item) => item.providerId === 'FIG')).toMatchObject({
      direction: 'outgoing',
      text: 'Figurinha enviada'
    });
  });
});

describe('desconectar', () => {
  it('pelo celular: a conexão sai e o painel avisa', async () => {
    const { conectar, status } = await iniciar();
    await conectar();
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } }
    });
    await esperar(async () => (await status()).configured === false);
    expect((await status()).web).toMatchObject({ status: 'desconectado' });
    expect((await status()).web.mensagem).toMatch(/celular/);
  });

  it('pelo painel: sai do aparelho conectado e apaga a sessão guardada', async () => {
    const { chamar, token, conectar, status, businessId } = await iniciar();
    await conectar();
    const sessao = join(pasta, 'whatsapp-web', businessId);
    mkdirSync(sessao, { recursive: true });
    writeFileSync(join(sessao, 'creds.json'), '{}');
    const resposta = await chamar('POST', '/api/whatsapp/web/disconnect', {}, token);
    expect(resposta.status).toBe(200);
    expect(ultimo().logout).toHaveBeenCalled();
    expect(existsSync(sessao)).toBe(false);
    expect((await status()).configured).toBe(false);
  });

  it('queda de rede com a loja conectada: reconecta sozinho', async () => {
    const { conectar, status } = await iniciar();
    await conectar();
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 428 } } }
    });
    await esperar(async () => (await status()).web?.status === 'reconectando');
    // Continua "configurado": avisos e automações tentam de novo quando voltar.
    expect((await status()).configured).toBe(true);
    await esperar(() => sockets.length === 2);
    ultimo().user = { id: '5521999990000@s.whatsapp.net' };
    ultimo().emitir('connection.update', { connection: 'open' });
    await esperar(async () => (await status()).web?.status === 'conectado');
  });
});

describe('aviso de WhatsApp desconectado', () => {
  /** Troca o fetch global: os e-mails (Resend) ficam guardados em vez de sair. */
  function capturarEmails() {
    process.env.RESEND_API_KEY = 're_teste';
    process.env.EMAIL_FROM = 'Delivery das Quebradas <avisos@exemplo.com>';
    const emails: { to: string[]; subject: string; text: string }[] = [];
    globalThis.fetch = (async (url: string, opcoes?: RequestInit) => {
      if (String(url).includes('api.resend.com')) {
        const email = JSON.parse(String(opcoes?.body));
        // Só os avisos de queda (o cadastro também manda o e-mail de confirmação).
        if (/WhatsApp/.test(email.subject)) emails.push(email);
        return new Response('{}', { status: 200 });
      }
      return fetchOriginal(url, opcoes);
    }) as typeof fetch;
    return emails;
  }
  afterEach(() => {
    globalThis.fetch = fetchOriginal;
  });
  const fechar401 = () =>
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 401 } } }
    });

  it('desconectado pelo celular: o dono recebe um e-mail e o painel mostra a queda até conectar de novo', async () => {
    const emails = capturarEmails();
    const { conectar, status } = await iniciar();
    await conectar();
    fechar401();
    await esperar(async () => (await status()).queda?.motivo === 'celular');
    await esperar(() => emails.length === 1);
    expect(emails[0].to).toEqual(['dona@loja.com']);
    expect(emails[0].subject).toBe('WhatsApp da Pizzaria desconectado');
    expect(emails[0].text).toMatch(/desconectado pelo celular/);
    expect(emails[0].text).toContain('https://app.exemplo.com/dashboard?tela=whatsapp');
    await conectar();
    await esperar(async () => !(await status()).queda);
  });

  it('caiu de novo pouco depois: a faixa volta, mas não manda outro e-mail', async () => {
    const emails = capturarEmails();
    const { conectar, status } = await iniciar();
    await conectar();
    fechar401();
    await esperar(async () => Boolean((await status()).queda));
    await conectar();
    await esperar(async () => !(await status()).queda);
    fechar401();
    await esperar(async () => Boolean((await status()).queda));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(emails).toHaveLength(1);
  });

  it('queda de rede: avisa só se não voltar a tempo', async () => {
    const emails = capturarEmails();
    const { conectar, status, web } = await iniciar();
    // A primeira tentativa de reconexão sai em 2 s: o prazo do aviso fica um pouco depois.
    web.definirEsperaAntesDoAviso(3_000);
    await conectar();
    // Volta antes do prazo: nenhum aviso.
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 428 } } }
    });
    await esperar(() => sockets.length === 2);
    ultimo().user = { id: '5521999990000@s.whatsapp.net' };
    ultimo().emitir('connection.update', { connection: 'open' });
    await esperar(async () => (await status()).web?.status === 'conectado');
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect((await status()).queda).toBeUndefined();
    expect(emails).toHaveLength(0);
    // Não volta: depois do prazo, avisa.
    ultimo().emitir('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 428 } } }
    });
    await new Promise((resolve) => setTimeout(resolve, 3_300));
    await esperar(async () => (await status()).queda?.motivo === 'sem-conexao');
    await esperar(() => emails.length === 1);
    expect(emails[0].text).toMatch(/não voltou sozinha/);
  });

  it('desconectado pelo painel, de propósito: sem aviso nem faixa', async () => {
    const emails = capturarEmails();
    const { chamar, token, conectar, status } = await iniciar();
    await conectar();
    expect((await chamar('POST', '/api/whatsapp/web/disconnect', {}, token)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await status()).queda).toBeUndefined();
    expect(emails).toHaveLength(0);
  });
});

describe('conteúdo das mensagens do WhatsApp Web', () => {
  it('traduz texto, botões, localização, mídia e ignora reações', () => {
    expect(parseWebMessage({ conversation: '  Oi  ' })).toEqual({ text: 'Oi', kind: 'text' });
    expect(parseWebMessage({ ephemeralMessage: { message: { extendedTextMessage: { text: 'Some' } } } })).toEqual({
      text: 'Some',
      kind: 'text'
    });
    expect(
      parseWebMessage({ buttonsResponseMessage: { selectedButtonId: 'ok:1', selectedDisplayText: 'Confirmar' } })
    ).toEqual({ text: 'Confirmar', kind: 'button', replyId: 'ok:1' });
    expect(parseWebMessage({ locationMessage: { degreesLatitude: -22.9, degreesLongitude: -43.2 } })).toMatchObject({
      kind: 'location',
      location: { latitude: -22.9, longitude: -43.2 }
    });
    expect(parseWebMessage({ locationMessage: { degreesLatitude: 200, degreesLongitude: 0 } })).toBeNull();
    expect(parseWebMessage({ imageMessage: { caption: 'Quero este' } })).toMatchObject({
      text: 'Quero este',
      kind: 'text'
    });
    expect(parseWebMessage({ stickerMessage: {} })).toMatchObject({ kind: 'media' });
    expect(parseWebMessage({ reactionMessage: { text: '👍' } })).toBeNull();
    expect(parseWebMessage({ protocolMessage: {} })).toBeNull();
    expect(parseWebMessage({ messageContextInfo: {} })).toBeNull();
    expect(parseWebMessage({ pollCreationMessage: {} } as never)).toMatchObject({ kind: 'media' });
  });
});
