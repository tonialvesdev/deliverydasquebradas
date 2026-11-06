/** Dados que a Meta devolve ao concluir o cadastro do WhatsApp (Embedded Signup v4). */
export type SignupSession = { phone_number_id: string; waba_id: string };

export type SignupEvent = { kind: 'done'; session: SignupSession } | { kind: 'failed'; message: string };

/** Só o próprio facebook.com, por https. `evilfacebook.com` também termina em "facebook.com". */
function fromMeta(origin: string) {
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'https:' && (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'));
  } catch {
    return false;
  }
}

/**
 * Lê uma mensagem da janela da Meta. Devolve null para o que não é do cadastro. A v4 permite terminar sem número de
 * telefone, e aqui o número é indispensável: sem ele, a loja não recebe nem envia mensagens.
 */
export function readSignupEvent(origin: string, data: unknown): SignupEvent | null {
  if (!fromMeta(origin)) return null;
  let payload: { type?: unknown; event?: unknown; data?: Record<string, unknown> } | null;
  try {
    payload = typeof data === 'string' ? JSON.parse(data) : (data as typeof payload);
  } catch {
    return null;
  }
  if (payload?.type !== 'WA_EMBEDDED_SIGNUP' || typeof payload.event !== 'string') return null;
  const details = payload.data ?? {};
  if (payload.event === 'CANCEL') return { kind: 'failed', message: 'A conexão com a Meta foi cancelada.' };
  if (payload.event === 'ERROR')
    return {
      kind: 'failed',
      message:
        typeof details.error_message === 'string' && details.error_message
          ? `A Meta informou um erro: ${details.error_message}`
          : 'A Meta informou um erro na conexão. Tente novamente.'
    };
  if (!payload.event.startsWith('FINISH')) return null;
  const { phone_number_id: phone, waba_id: account } = details;
  if (typeof phone === 'string' && phone && typeof account === 'string' && account)
    return { kind: 'done', session: { phone_number_id: phone, waba_id: account } };
  return {
    kind: 'failed',
    message: 'A conexão terminou sem um número de telefone. Conecte de novo e escolha o número da loja.'
  };
}
