import { afterEach, describe, expect, it } from 'vitest';
import { demoEnabled, demoLoginBlocked } from './demoAccount';

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
});

describe('conta de demonstração', () => {
  it('fica ligada em desenvolvimento e no app desktop', () => {
    process.env.NODE_ENV = 'development';
    expect(demoEnabled()).toBe(true);
    process.env.NODE_ENV = 'production';
    process.env.MAISPEDIDO_DEMO_SEED_FILE = '/app/desktop/demo-account.json';
    expect(demoEnabled()).toBe(true);
  });

  it('fica desligada num servidor de produção, a não ser que seja pedida', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.MAISPEDIDO_DEMO_SEED_FILE;
    delete process.env.HABILITAR_DEMO;
    expect(demoEnabled()).toBe(false);
    process.env.HABILITAR_DEMO = '1';
    expect(demoEnabled()).toBe(true);
    process.env.DESATIVAR_DEMO = '1';
    expect(demoEnabled()).toBe(false);
  });

  it('no desktop liberado para a rede, a demonstração só entra do próprio computador', () => {
    process.env.NODE_ENV = 'development';
    expect(demoLoginBlocked('demo@maispedido.ai', '192.168.0.20')).toBe(false);
    process.env.MAISPEDIDO_DEMO_SOMENTE_LOCAL = '1';
    expect(demoLoginBlocked('demo@maispedido.ai', '192.168.0.20')).toBe(true);
    expect(demoLoginBlocked('demo@maispedido.ai', '::ffff:192.168.0.20')).toBe(true);
    expect(demoLoginBlocked('demo@maispedido.ai', '127.0.0.1')).toBe(false);
    expect(demoLoginBlocked('demo@maispedido.ai', '::ffff:127.0.0.1')).toBe(false);
    expect(demoLoginBlocked('dono@pizzaria.com', '192.168.0.20')).toBe(false);
  });
});
