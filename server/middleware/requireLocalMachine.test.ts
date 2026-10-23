import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import { isLocalMachineRequest } from './requireLocalMachine';

const pedido = (remoteAddress: string, headers: Record<string, string> = {}) =>
  ({ socket: { remoteAddress }, header: (name: string) => headers[name.toLowerCase()] }) as unknown as Request;

describe('acesso só pelo computador do sistema', () => {
  it('aceita o próprio computador', () => {
    expect(isLocalMachineRequest(pedido('127.0.0.1'))).toBe(true);
    expect(isLocalMachineRequest(pedido('::1'))).toBe(true);
    expect(isLocalMachineRequest(pedido('::ffff:127.0.0.1', { 'x-forwarded-for': '::1' }))).toBe(true);
  });

  it('recusa celular na rede local', () => {
    expect(isLocalMachineRequest(pedido('192.168.0.15'))).toBe(false);
    // Pelo proxy do Vite o pedido chega de localhost, mas o cabeçalho revela o celular.
    expect(isLocalMachineRequest(pedido('127.0.0.1', { 'x-forwarded-for': '192.168.0.15' }))).toBe(false);
  });

  it('recusa acesso pela internet através de túnel', () => {
    expect(isLocalMachineRequest(pedido('127.0.0.1', { 'cf-connecting-ip': '203.0.113.9' }))).toBe(false);
    expect(isLocalMachineRequest(pedido('127.0.0.1', { forwarded: 'for=203.0.113.9' }))).toBe(false);
  });
});
