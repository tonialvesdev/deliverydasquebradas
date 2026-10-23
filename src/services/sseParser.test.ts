import { describe, expect, it } from 'vitest';
import { createSseParser, type SseEvent } from './sseParser';

function collect() {
  const events: SseEvent[] = [];
  return { events, parser: createSseParser((event) => events.push(event)) };
}

describe('leitor de eventos do servidor', () => {
  it('lê um evento completo', () => {
    const { events, parser } = collect();
    parser.push('event: orders\ndata: {}\n\n');
    expect(events).toEqual([{ event: 'orders', data: '{}' }]);
  });

  it('junta pedaços que chegam cortados no meio do evento', () => {
    const { events, parser } = collect();
    parser.push('event: ord');
    parser.push('ers\ndata: {}');
    expect(events).toEqual([]);
    parser.push('\n\n');
    expect(events).toEqual([{ event: 'orders', data: '{}' }]);
  });

  it('separa vários eventos que chegam no mesmo pedaço', () => {
    const { events, parser } = collect();
    parser.push('event: orders\ndata: {}\n\nevent: whatsapp\ndata: {}\n\n');
    expect(events.map((item) => item.event)).toEqual(['orders', 'whatsapp']);
  });

  it('ignora comentários de keep-alive e a linha retry', () => {
    const { events, parser } = collect();
    parser.push('retry: 3000\n: conectado\n\n: ping\n\n');
    expect(events).toEqual([]);
    parser.push('event: orders\ndata: {}\n\n');
    expect(events).toHaveLength(1);
  });

  it('aceita quebras de linha CRLF', () => {
    const { events, parser } = collect();
    parser.push('event: orders\r\ndata: {}\r\n\r\nevent: whatsapp\r\ndata: {}\r\n\r\n');
    expect(events.map((item) => item.event)).toEqual(['orders', 'whatsapp']);
  });

  it('usa "message" quando o evento não tem nome e junta várias linhas de data', () => {
    const { events, parser } = collect();
    parser.push('data: linha 1\ndata: linha 2\n\n');
    expect(events).toEqual([{ event: 'message', data: 'linha 1\nlinha 2' }]);
  });
});
