/**
 * Limite de tentativas por chave (IP, e-mail) numa janela de tempo, em memória.
 * Protege login, cadastro e recuperação de senha contra quem tenta adivinhar
 * senhas ou dispara e-mails sem parar. Reiniciar o servidor zera as contagens,
 * o que é aceitável: o objetivo é frear tentativas em sequência.
 */
export class AttemptLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number
  ) {}

  private recent(key: string, now: number) {
    const list = (this.attempts.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (list.length) this.attempts.set(key, list);
    else this.attempts.delete(key);
    return list;
  }

  /** Milissegundos até poder tentar de novo, ou 0 se está liberado. */
  blockedFor(key: string, now = Date.now()) {
    const list = this.recent(key, now);
    return list.length >= this.max ? this.windowMs - (now - list[0]) : 0;
  }

  record(key: string, now = Date.now()) {
    const list = this.recent(key, now);
    list.push(now);
    this.attempts.set(key, list);
    // Evita crescer sem limite com muitos IPs diferentes.
    if (this.attempts.size > 10_000) this.attempts.delete(this.attempts.keys().next().value!);
  }

  reset(key: string) {
    this.attempts.delete(key);
  }
}

export const minutesText = (ms: number) => {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
};
