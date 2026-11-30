import { describe, expect, it } from 'vitest';
import { returnPath } from './returnPath';

describe('volta depois de entrar', () => {
  it('volta para a tela interna pedida, com os parâmetros', () => {
    expect(returnPath({ from: '/planos?pagar=crm' })).toBe('/planos?pagar=crm');
    expect(returnPath({ reason: 'auth', from: '/dashboard' })).toBe('/dashboard');
  });

  it('nunca leva a outro site nem de volta às telas de acesso', () => {
    expect(returnPath({ from: '//golpe.com/planos' })).toBeNull();
    expect(returnPath({ from: '/\\golpe.com' })).toBeNull();
    expect(returnPath({ from: 'https://golpe.com' })).toBeNull();
    expect(returnPath({ from: '/login' })).toBeNull();
    expect(returnPath({ from: '/cadastro?x=1' })).toBeNull();
    expect(returnPath({ from: '/loginfo' })).toBe('/loginfo');
    expect(returnPath(null)).toBeNull();
    expect(returnPath({ from: 42 })).toBeNull();
  });
});
