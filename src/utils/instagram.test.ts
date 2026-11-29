import { describe, expect, it } from 'vitest';
import { novidadesPara, type Novidade } from '../config/novidades';
import { instagramHandle } from './instagram';
import { paperFromDriver, queueNameOf } from './thermalPrint';

describe('Instagram da loja', () => {
  it('guarda só o nome de usuário, de qualquer jeito que a loja digitar', () => {
    expect(instagramHandle('@Borgges.Pizzaria')).toBe('borgges.pizzaria');
    expect(instagramHandle('https://www.instagram.com/borgges/?hl=pt-br')).toBe('borgges');
    expect(instagramHandle('instagram.com/borgges_')).toBe('borgges_');
    expect(instagramHandle('meu insta')).toBe('');
    expect(instagramHandle(undefined)).toBe('');
  });
});

describe('Novidades dos administradores', () => {
  const nota = (id: string, audience?: 'admin'): Novidade => ({
    id,
    date: '2026-11-29',
    title: id,
    items: [],
    audience
  });
  it('o lojista não vê a nota dos administradores; o administrador vê todas', () => {
    const todas = [nota('2026-11-29-2', 'admin'), nota('2026-11-29-1')];
    expect(novidadesPara(false, todas).map((item) => item.id)).toEqual(['2026-11-29-1']);
    expect(novidadesPara(true, todas)).toHaveLength(2);
  });
});

describe('bobina pelo driver do Windows', () => {
  const encontrado = {
    printers: [
      { name: 'POS-58', displayName: 'POS-58', paper: 58 as const },
      { name: 'Generic / Text Only', displayName: 'Generic', paper: null }
    ]
  };
  it('a fila em uso diz a largura; sem informação do driver, não decide', () => {
    expect(queueNameOf({ connection: 'port', port: 'printer:POS-58' })).toBe('POS-58');
    expect(queueNameOf({ connection: 'windows', deviceName: 'Generic / Text Only' })).toBe('Generic / Text Only');
    expect(queueNameOf({ connection: 'port', port: 'COM3' })).toBe('');
    expect(paperFromDriver(encontrado, 'POS-58')).toBe(32);
    expect(paperFromDriver(encontrado, 'Generic / Text Only')).toBeUndefined();
    expect(paperFromDriver(null, 'POS-58')).toBeUndefined();
  });
});
