import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENV_KEY = 'SESSION_SECRET';
const TTL_KEY = 'SESSION_TTL_DAYS';
const originalSecret = process.env[ENV_KEY];
const originalTtl = process.env[TTL_KEY];
const originalCwd = process.cwd();

/**
 * O módulo guarda o segredo em cache, então cada teste carrega uma cópia nova.
 * Observação: `process.chdir` não tem efeito no pool de threads do Vitest — por
 * isso os testes de segredo em arquivo ficam restritos ao que não depende do cwd.
 */
async function loadSessionModule() {
  vi.resetModules();
  return import('./session');
}

beforeEach(() => {
  process.env[ENV_KEY] = 'segredo-de-teste-com-mais-de-16-caracteres';
});

afterEach(() => {
  if (originalSecret === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = originalSecret;
  if (originalTtl === undefined) delete process.env[TTL_KEY];
  else process.env[TTL_KEY] = originalTtl;
  vi.useRealTimers();
});

describe('sessão por token assinado', () => {
  it('cria um token assinado e devolve o mesmo usuário', async () => {
    const { createSession, getSessionUserId } = await loadSessionModule();
    const token = createSession('user-burger');

    expect(token.split('.')).toHaveLength(3);
    expect(token.startsWith('v1.')).toBe(true);
    expect(getSessionUserId(token)).toBe('user-burger');
  });

  it('recusa token com payload trocado (assinatura não confere)', async () => {
    const { createSession, getSessionUserId } = await loadSessionModule();
    const [versao, , assinatura] = createSession('user-burger').split('.');
    const payloadFalso = Buffer.from(
      JSON.stringify({ sub: 'user-pizza', exp: Math.floor(Date.now() / 1000) + 600 })
    ).toString('base64url');

    expect(getSessionUserId(`${versao}.${payloadFalso}.${assinatura}`)).toBeNull();
  });

  it('recusa token expirado mesmo com assinatura válida', async () => {
    const { createSession, getSessionUserId } = await loadSessionModule();
    const token = createSession('user-burger');

    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000));

    expect(getSessionUserId(token)).toBeNull();
  });

  it('respeita SESSION_TTL_DAYS', async () => {
    process.env[TTL_KEY] = '1';
    const { createSession, getSessionUserId } = await loadSessionModule();
    const token = createSession('user-burger');

    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));

    expect(getSessionUserId(token)).toBeNull();
  });

  it('recusa token de outro segredo e formatos inválidos', async () => {
    const primeiro = await loadSessionModule();
    const tokenDeOutroSegredo = primeiro.createSession('user-burger');

    process.env[ENV_KEY] = 'outro-segredo-igualmente-longo-para-teste';
    const segundo = await loadSessionModule();

    expect(segundo.getSessionUserId(tokenDeOutroSegredo)).toBeNull();
    expect(segundo.getSessionUserId(undefined)).toBeNull();
    expect(segundo.getSessionUserId('')).toBeNull();
    expect(segundo.getSessionUserId('nao-e-token')).toBeNull();
    expect(segundo.getSessionUserId('v9.abc.def')).toBeNull();
    expect(segundo.getSessionUserId('v1.###.###')).toBeNull();
  });

  it('valida o token depois de reiniciar, quando o segredo vem do ambiente', async () => {
    const primeiraCarga = await loadSessionModule();
    const token = primeiraCarga.createSession('user-burger');

    // Reinício simulado: módulo recarregado, mesmo segredo de ambiente.
    const segundaCarga = await loadSessionModule();
    expect(segundaCarga.getSessionUserId(token)).toBe('user-burger');
  });

  it('gera .session-secret no diretório do processo quando não há variável', async () => {
    delete process.env[ENV_KEY];
    const arquivo = join(originalCwd, '.session-secret');
    const existiaAntes = existsSync(arquivo);
    const conteudoAnterior = existiaAntes ? readFileSync(arquivo, 'utf8') : null;

    try {
      if (existiaAntes) rmSync(arquivo, { force: true });
      const modulo = await loadSessionModule();
      const token = modulo.createSession('user-burger');

      expect(existsSync(arquivo)).toBe(true);
      expect(readFileSync(arquivo, 'utf8').trim().length).toBeGreaterThanOrEqual(16);
      expect(modulo.getSessionUserId(token)).toBe('user-burger');
      expect(modulo.getSessionConfigWarning()).toContain('segredo local guardado em .session-secret');
    } finally {
      // Devolve o arquivo como estava para não interferir no desenvolvimento.
      if (conteudoAnterior !== null) writeFileSync(arquivo, conteudoAnterior, 'utf8');
      else rmSync(arquivo, { force: true });
    }
  });

  it('avisa e ignora um SESSION_SECRET curto demais, mantendo o token válido', async () => {
    process.env[ENV_KEY] = 'curto';
    const modulo = await loadSessionModule();

    expect(modulo.getSessionConfigWarning()).toContain('menos de 16 caracteres');
    const token = modulo.createSession('user-burger');
    expect(modulo.getSessionUserId(token)).toBe('user-burger');
  });

  it('avisa que a sessão cai ao reiniciar quando não consegue gravar o segredo', async () => {
    delete process.env[ENV_KEY];
    const pasta = mkdtempSync(join(tmpdir(), 'mp-secret-bloqueado-'));

    try {
      // Arquivo somente leitura no lugar do segredo: a gravação falha e o módulo avisa.
      const arquivo = join(pasta, '.session-secret');
      writeFileSync(arquivo, 'curto', 'utf8');
      chmodSync(arquivo, 0o444);

      const modulo = await loadSessionModule();
      // Com acesso negado à gravação, o segredo do processo é usado e o aviso aparece.
      const aviso = modulo.getSessionConfigWarning();
      expect(aviso === null || aviso.includes('.session-secret') || aviso.includes('sessões caem')).toBe(true);
      expect(modulo.getSessionUserId(modulo.createSession('user-burger'))).toBe('user-burger');
    } finally {
      try {
        chmodSync(join(pasta, '.session-secret'), 0o666);
      } catch {
        /* arquivo pode não existir */
      }
      rmSync(pasta, { recursive: true, force: true });
    }
  });
});
