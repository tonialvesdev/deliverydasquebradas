/**
 * A biblioteca de criptografia do WhatsApp Web (libsignal, usada pelo Baileys) escreve no console a sessão
 * inteira, com as chaves (rootKey, baseKey, chaves efêmeras), toda vez que abre ou fecha uma sessão:
 * `console.info("Closing session:", session)`. O registro do servidor (docker logs) guardava essas chaves.
 *
 * Este filtro mantém a frase (dá para ver que a sessão abriu ou fechou) e descarta o objeto com as chaves.
 * Vale para o processo todo e é instalado uma vez, antes de qualquer conexão do WhatsApp.
 */
const SIGNAL_SESSION_LOG =
  /^(Closing session|Opening session|Removing old closed session|Session already (closed|open)|Closing open session in favor)/;

let installed = false;

export function hideSignalSessionKeys() {
  if (installed) return;
  installed = true;
  for (const level of ['log', 'info', 'warn', 'debug'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && SIGNAL_SESSION_LOG.test(args[0])) {
        original(`[whatsapp] ${args[0].replace(/:\s*$/, '')}`);
        return;
      }
      original(...args);
    };
  }
}
