import { afterEach, describe, expect, it, vi } from 'vitest';

describe('registro do servidor sem as chaves do WhatsApp', () => {
  const originais = { log: console.log, info: console.info, warn: console.warn, debug: console.debug };
  afterEach(() => {
    Object.assign(console, originais);
    vi.resetModules();
  });

  it('mantém a frase da libsignal e descarta a sessão com as chaves', async () => {
    const escrito: unknown[][] = [];
    console.info = (...args: unknown[]) => void escrito.push(args);
    console.log = (...args: unknown[]) => void escrito.push(args);
    const { hideSignalSessionKeys } = await import('./logSeguro');
    hideSignalSessionKeys();

    const sessao = { currentRatchet: { rootKey: Buffer.from('segredo-da-sessao') } };
    console.info('Closing session:', sessao);
    console.log('[deliverydq] banco de dados: SQLite', { normal: true });

    expect(escrito[0]).toEqual(['[whatsapp] Closing session']);
    expect(JSON.stringify(escrito)).not.toContain('segredo');
    // O resto do registro do sistema continua igual.
    expect(escrito[1]).toEqual(['[deliverydq] banco de dados: SQLite', { normal: true }]);
  });
});
