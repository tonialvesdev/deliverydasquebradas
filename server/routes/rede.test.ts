import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { User } from '../../src/types';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const ambienteOriginal = { ...process.env };
let pasta: string;
let servidor: Server | undefined;
let fechar: (() => void) | undefined;

/** JPEG mínimo com um bloco EXIF (onde o celular grava a localização) e dados de imagem suficientes. */
function jpegComLocalizacao() {
  const segmento = (marcador: number, conteudo: Buffer) => {
    const cabecalho = Buffer.from([0xff, marcador, 0, 0]);
    cabecalho.writeUInt16BE(conteudo.length + 2, 2);
    return Buffer.concat([cabecalho, conteudo]);
  };
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segmento(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'binary')),
    segmento(0xe1, Buffer.from('Exif\0\0GPS-22.9123,-43.2456 Samsung Galaxy', 'binary')),
    segmento(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda]),
    Buffer.alloc(3000, 7),
    Buffer.from([0xff, 0xd9])
  ]);
}
const dataUrl = (buffer: Buffer) => `data:image/jpeg;base64,${buffer.toString('base64')}`;

async function iniciar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  await repositorio.writeCollection<User>('users', [
    { id: 'ana', name: 'Ana Atendimento', email: 'ana@ddq.test', staffRole: 'attendant' } as User,
    { id: 'dono', name: 'Dono da Loja', email: 'dono@loja.test', businessId: 'b1' } as User
  ]);
  const { createApp } = await import('../app');
  const { createSession } = await import('../auth/session');
  servidor = createApp().listen(0);
  await new Promise((resolve) => servidor!.once('listening', resolve));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const chamar = async (metodo: string, caminho: string, corpo?: unknown, cabecalhos: Record<string, string> = {}) => {
    const resposta = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...cabecalhos },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const tipo = resposta.headers.get('content-type') ?? '';
    return {
      status: resposta.status,
      corpo: tipo.includes('json') ? await resposta.json() : Buffer.from(await resposta.arrayBuffer())
    };
  };
  return { chamar, base, sessaoDe: (id: string) => createSession(id) };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ddq-rede-'));
  process.env.DELIVERYDQ_DATA_DIR = pasta;
  process.env.SESSION_SECRET = 'segredo-de-teste-com-mais-de-16-caracteres';
  process.env.DELIVERYDQ_SESSION_SECRET_FILE = join(pasta, 'segredo');
});
afterEach(async () => {
  await new Promise((resolve) => (servidor ? servidor.close(resolve) : resolve(undefined)));
  servidor = undefined;
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

const CADASTRO = {
  nome: 'Caio Ribeiro',
  telefone: '(21) 98888-7777',
  cpf: '529.982.247-25',
  nascimento: '1995-04-10',
  senha: 'senha-forte-123'
};

describe('entregador da rede', () => {
  it('cadastro completo: etapas, fotos sem localização e criptografadas, análise e aprovação pela Central', async () => {
    const { chamar, sessaoDe } = await iniciar();

    const criado = await chamar('POST', '/api/rede/cadastro', CADASTRO);
    expect(criado.status).toBe(201);
    const rede = { 'x-rede-token': criado.corpo.token as string };
    expect(criado.corpo.entregador).not.toHaveProperty('senha');
    expect(criado.corpo.entregador.situacao).toBe('rascunho');

    // Mesmo celular ou CPF: não cria outro cadastro.
    expect((await chamar('POST', '/api/rede/cadastro', CADASTRO)).status).toBe(409);
    // Menor de idade: não.
    expect(
      (
        await chamar('POST', '/api/rede/cadastro', {
          ...CADASTRO,
          telefone: '21977776666',
          cpf: '11144477735',
          nascimento: '2015-01-01'
        })
      ).status
    ).toBe(400);

    // Etapas.
    expect((await chamar('PATCH', '/api/rede/eu', { cidade: 'Rio de Janeiro', uf: 'RJ' }, rede)).status).toBe(200);
    expect(
      (await chamar('PATCH', '/api/rede/eu', { veiculo: 'moto', placa: 'abc-1d23', cnhEar: true }, rede)).status
    ).toBe(200);
    expect(
      (
        await chamar(
          'PATCH',
          '/api/rede/eu',
          { bairros: ['Curicica', 'curicica', 'Taquara'], dias: [1, 2, 9], turnos: ['noite', 'x'] },
          rede
        )
      ).corpo.entregador
    ).toMatchObject({ bairros: ['Curicica', 'Taquara'], dias: [1, 2], turnos: ['noite'], placa: 'ABC1D23' });
    // Chave CPF de outra pessoa não vale.
    expect((await chamar('PATCH', '/api/rede/eu', { pix: { tipo: 'cpf', chave: '11144477735' } }, rede)).status).toBe(
      400
    );
    expect((await chamar('PATCH', '/api/rede/eu', { pix: { tipo: 'cpf', chave: '52998224725' } }, rede)).status).toBe(
      200
    );
    expect((await chamar('PATCH', '/api/rede/eu', { termo: true }, rede)).status).toBe(200);

    // Sem documentos, não envia.
    const cedo = await chamar('POST', '/api/rede/eu/enviar', undefined, rede);
    expect(cedo.status).toBe(400);
    expect(cedo.corpo.message).toMatch(/CNH/);

    // Fotos: só JPEG; o EXIF (localização) sai; o arquivo guardado é criptografado.
    expect(
      (await chamar('POST', '/api/rede/eu/documentos', { tipo: 'cnh', imagem: 'data:image/png;base64,AAAA' }, rede))
        .status
    ).toBe(400);
    const foto = jpegComLocalizacao();
    expect((await chamar('POST', '/api/rede/eu/documentos', { tipo: 'cnh', imagem: dataUrl(foto) }, rede)).status).toBe(
      200
    );
    await chamar('POST', '/api/rede/eu/documentos', { tipo: 'crlv', imagem: dataUrl(foto) }, rede);
    await chamar('POST', '/api/rede/eu/documentos', { tipo: 'antecedentes', imagem: dataUrl(foto) }, rede);
    const comSelfie = await chamar('POST', '/api/rede/eu/documentos', { tipo: 'selfie', imagem: dataUrl(foto) }, rede);
    expect(comSelfie.corpo.falta).toEqual([]);
    const entregadorId = comSelfie.corpo.entregador.id as string;
    const pastaDocs = join(pasta, 'privado', 'rede-documentos', entregadorId);
    const arquivos = readdirSync(pastaDocs);
    expect(arquivos).toHaveLength(4);
    const guardado = readFileSync(join(pastaDocs, arquivos[0]));
    expect(guardado.includes(Buffer.from('GPS-22.9123'))).toBe(false);
    expect(guardado.includes(Buffer.from('JFIF'))).toBe(false);

    // Reenviar a CNH troca a foto e apaga a anterior.
    await chamar('POST', '/api/rede/eu/documentos', { tipo: 'cnh', imagem: dataUrl(foto) }, rede);
    expect(readdirSync(pastaDocs)).toHaveLength(4);

    const enviado = await chamar('POST', '/api/rede/eu/enviar', undefined, rede);
    expect(enviado.corpo.entregador.situacao).toBe('em_analise');
    // Em análise, o entregador não mexe mais.
    expect((await chamar('PATCH', '/api/rede/eu', { cidade: 'Niterói' }, rede)).status).toBe(400);

    // Central: só a equipe com a área "couriers" entra.
    const dono = { 'x-session-token': sessaoDe('dono') };
    expect((await chamar('GET', '/api/admin/rede/entregadores', undefined, dono)).status).toBe(403);
    const ana = { 'x-session-token': sessaoDe('ana') };
    const fila = await chamar('GET', '/api/admin/rede/entregadores', undefined, ana);
    expect(fila.corpo.contagem.em_analise).toBe(1);
    expect(fila.corpo.lista[0]).toMatchObject({ nome: 'Caio Ribeiro', veiculo: 'moto' });

    const ficha = await chamar('GET', `/api/admin/rede/entregadores/${entregadorId}`, undefined, ana);
    expect(ficha.corpo.cpf).toBe('***.982.247-**');
    expect(ficha.corpo.pix.chave).toBe('529…25');

    // Documento abre por link temporário; fica no histórico quem viu.
    const cnh = ficha.corpo.documentos.find((item: { tipo: string }) => item.tipo === 'cnh');
    const link = await chamar(
      'POST',
      `/api/admin/rede/entregadores/${entregadorId}/documentos/${cnh.arquivo}/link`,
      {},
      ana
    );
    const imagem = await chamar('GET', link.corpo.url);
    expect(imagem.status).toBe(200);
    expect((imagem.corpo as Buffer).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect((imagem.corpo as Buffer).includes(Buffer.from('GPS-22.9123'))).toBe(false);
    expect((await chamar('GET', '/api/rede-docs/token-falso.assinatura')).status).toBe(410);

    // Aprovar sem conferir os documentos: não.
    const cedoDemais = await chamar(
      'POST',
      `/api/admin/rede/entregadores/${entregadorId}/acao`,
      { acao: 'aprovar' },
      ana
    );
    expect(cedoDemais.status).toBe(400);

    // Reprova a selfie e pede correção: o entregador volta a poder editar.
    const selfie = ficha.corpo.documentos.find((item: { tipo: string }) => item.tipo === 'selfie');
    // CNH, documento do veículo e antecedentes: a Central anota até quando valem.
    expect(
      (
        await chamar(
          'PATCH',
          `/api/admin/rede/entregadores/${entregadorId}/documentos/${cnh.arquivo}`,
          { situacao: 'aprovado' },
          ana
        )
      ).status
    ).toBe(400);
    for (const tipo of ['cnh', 'crlv', 'antecedentes'])
      await chamar(
        'PATCH',
        `/api/admin/rede/entregadores/${entregadorId}/documentos/${
          ficha.corpo.documentos.find((item: { tipo: string }) => item.tipo === tipo).arquivo
        }`,
        { situacao: 'aprovado', validoAte: '2030-01-31' },
        ana
      );
    await chamar(
      'PATCH',
      `/api/admin/rede/entregadores/${entregadorId}/documentos/${selfie.arquivo}`,
      { situacao: 'reprovado', motivo: 'Foto escura' },
      ana
    );
    const correcao = await chamar(
      'POST',
      `/api/admin/rede/entregadores/${entregadorId}/acao`,
      { acao: 'pedir_correcao', motivo: 'Tire a selfie perto de uma janela.' },
      ana
    );
    expect(correcao.corpo.situacao).toBe('pendente');
    const vista = await chamar('GET', '/api/rede/eu', undefined, rede);
    expect(vista.corpo.entregador.motivo).toBe('Tire a selfie perto de uma janela.');
    expect(vista.corpo.falta).toEqual([{ etapa: 'documentos', texto: expect.stringContaining('Envie de novo') }]);

    // Reenvia a selfie e manda de novo; a Central confere e aprova.
    await chamar('POST', '/api/rede/eu/documentos', { tipo: 'selfie', imagem: dataUrl(foto) }, rede);
    expect((await chamar('POST', '/api/rede/eu/enviar', undefined, rede)).corpo.entregador.situacao).toBe('em_analise');
    const nova = await chamar('GET', `/api/admin/rede/entregadores/${entregadorId}`, undefined, ana);
    const novaSelfie = nova.corpo.documentos.find((item: { tipo: string }) => item.tipo === 'selfie');
    await chamar(
      'PATCH',
      `/api/admin/rede/entregadores/${entregadorId}/documentos/${novaSelfie.arquivo}`,
      { situacao: 'aprovado' },
      ana
    );
    const aprovado = await chamar(
      'POST',
      `/api/admin/rede/entregadores/${entregadorId}/acao`,
      { acao: 'aprovar' },
      ana
    );
    expect(aprovado.corpo.situacao).toBe('aprovado');

    const cobertura = await chamar('GET', '/api/admin/rede/cobertura', undefined, ana);
    expect(cobertura.corpo.bairros).toEqual([
      { cidade: 'Rio de Janeiro/RJ', bairro: 'Curicica', aprovados: 1, emAnalise: 0 },
      { cidade: 'Rio de Janeiro/RJ', bairro: 'Taquara', aprovados: 1, emAnalise: 0 }
    ]);

    // Entrar de novo com celular e senha.
    expect((await chamar('POST', '/api/rede/entrar', { telefone: '21988887777', senha: 'errada' })).status).toBe(401);
    const entrou = await chamar('POST', '/api/rede/entrar', { telefone: '21988887777', senha: CADASTRO.senha });
    expect(entrou.corpo.entregador.situacao).toBe('aprovado');

    // Excluir a conta: sai na hora (não entra mais); as fotos ficam 6 meses e o resto 5 anos (prazos de guarda).
    expect((await chamar('DELETE', '/api/rede/eu', { senha: CADASTRO.senha }, rede)).status).toBe(204);
    expect((await chamar('POST', '/api/rede/entrar', { telefone: '21988887777', senha: CADASTRO.senha })).status).toBe(
      401
    );
    expect(readdirSync(pastaDocs)).toHaveLength(4);
    const { limparCadastrosAntigos } = await import('../services/redeEntregadores');
    expect(await limparCadastrosAntigos(Date.now() + 181 * 86_400_000)).toEqual({ apagados: 0, semFotos: 1 });
    expect(() => readdirSync(pastaDocs)).toThrow();
    expect(await limparCadastrosAntigos(Date.now() + 6 * 365 * 86_400_000)).toEqual({ apagados: 1, semFotos: 0 });
  });

  it('a sessão da loja não serve como sessão de entregador, e vice-versa', async () => {
    const { chamar, sessaoDe } = await iniciar();
    expect((await chamar('GET', '/api/rede/eu', undefined, { 'x-rede-token': sessaoDe('dono') })).status).toBe(401);
    const criado = await chamar('POST', '/api/rede/cadastro', CADASTRO);
    expect((await chamar('GET', '/api/dashboard', undefined, { 'x-session-token': criado.corpo.token })).status).toBe(
      401
    );
  });

  it('teste provisório: equipe entra com a conta do gestor; dono de loja comum não', async () => {
    const { chamar, sessaoDe } = await iniciar();
    const dono = await chamar('POST', '/api/rede/entrar-com-gestor', {}, { 'x-session-token': sessaoDe('dono') });
    expect(dono.status).toBe(403);
    const ana = await chamar('POST', '/api/rede/entrar-com-gestor', {}, { 'x-session-token': sessaoDe('ana') });
    expect(ana.status).toBe(200);
    expect(ana.corpo.entregador).toMatchObject({ nome: 'Ana Atendimento', contaGestor: 'ana', situacao: 'aprovado' });
    expect(ana.corpo.falta[0]).toEqual({ etapa: 'dados', texto: 'Informe o celular com DDD.' });
    // Entrar de novo usa o mesmo cadastro.
    const outraVez = await chamar('POST', '/api/rede/entrar-com-gestor', {}, { 'x-session-token': sessaoDe('ana') });
    expect(outraVez.corpo.entregador.id).toBe(ana.corpo.entregador.id);
    expect((await chamar('POST', '/api/rede/entrar-com-gestor', {})).status).toBe(401);
  });
});
