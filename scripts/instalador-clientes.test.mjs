import { describe, expect, it } from 'vitest';
import { conferirServidor, validarEndereco } from './instalador-clientes.mjs';

describe('endereço do instalador dos clientes', () => {
  it('aceita https e guarda só a origem', () => {
    expect(validarEndereco(' https://app.minhaloja.com.br/login ')).toEqual({
      origem: 'https://app.minhaloja.com.br',
      local: false
    });
  });

  it('aceita http só neste computador, marcado como teste', () => {
    expect(validarEndereco('http://127.0.0.1:3695')).toEqual({ origem: 'http://127.0.0.1:3695', local: true });
  });

  it.each([
    ['vazio', ''],
    ['ausente', undefined],
    ['sem protocolo', 'app.minhaloja.com.br'],
    ['http público, que o app ignoraria em silêncio', 'http://app.minhaloja.com.br'],
    ['http na rede interna', 'http://192.168.0.10:3000'],
    ['exemplo da documentação', 'https://app.seudominio.com.br'],
    ['exemplo do .env.example', 'https://SEU_DOMINIO'],
    ['exemplo do repositório', 'https://pedidos.exemplo.com.br'],
    ['sem domínio', 'https://servidor']
  ])('recusa: %s', (_nome, valor) => {
    expect(validarEndereco(valor).erro).toBeTruthy();
  });
});

describe('conferência do servidor', () => {
  const respondendo = (status, corpo) => async () => new Response(corpo, { status });

  it('passa quando o servidor se identifica', async () => {
    const buscar = respondendo(200, JSON.stringify({ ok: true, app: 'deliverydq' }));
    expect(await conferirServidor('https://a.com.br', buscar)).toBe('');
  });

  it('recusa outro site, erro do servidor e servidor fora do ar', async () => {
    expect(await conferirServidor('https://a.com.br', respondendo(200, '<html></html>'))).toContain(
      'não é um servidor'
    );
    expect(await conferirServidor('https://a.com.br', respondendo(502, '{"app":"deliverydq"}'))).toContain(
      'não é um servidor'
    );
    const foraDoAr = async () => {
      throw new TypeError('fetch failed');
    };
    expect(await conferirServidor('https://a.com.br', foraDoAr)).toContain('Não consegui acessar');
  });
});
