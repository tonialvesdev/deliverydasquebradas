/**
 * Leitor incremental do formato Server-Sent Events (`text/event-stream`).
 *
 * Os pedaços que chegam pela rede não respeitam a fronteira dos eventos: um evento
 * pode vir cortado ao meio ou vários juntos. O parser guarda o que sobrou e só
 * entrega eventos completos (terminados por linha em branco).
 */
export type SseEvent = { event: string; data: string };

export function createSseParser(onEvent: (event: SseEvent) => void) {
  let buffer = '';

  const dispatch = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const rawLine of block.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      // Linhas vazias e comentários (": ping") só mantêm a conexão viva.
      if (!line || line.startsWith(':')) continue;
      const separator = line.indexOf(':');
      const field = separator === -1 ? line : line.slice(0, separator);
      const value = separator === -1 ? '' : line.slice(separator + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    // Bloco só com comentários ou "retry:" não é um evento.
    if (data.length || event !== 'message') onEvent({ event, data: data.join('\n') });
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      let boundary: number;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + (buffer[boundary] === '\r' ? 4 : 2));
        dispatch(block);
      }
    }
  };
}
