import { describe, expect, it } from 'vitest';
import { clampPosition } from './useDraggablePosition';

const viewport = { width: 1000, height: 700 };
const size = { width: 40, height: 40 };

describe('clampPosition', () => {
  it('mantém posições válidas como estão', () => {
    expect(clampPosition({ x: 300, y: 200 }, size, viewport)).toEqual({ x: 300, y: 200 });
  });

  it('não deixa o ícone sair pela esquerda ou pelo topo', () => {
    expect(clampPosition({ x: -50, y: -10 }, size, viewport)).toEqual({ x: 6, y: 6 });
  });

  it('não deixa o ícone sair pela direita ou por baixo', () => {
    expect(clampPosition({ x: 2000, y: 2000 }, size, viewport)).toEqual({ x: 954, y: 654 });
  });

  it('em janela menor que o ícone, usa a margem mínima', () => {
    expect(clampPosition({ x: 50, y: 50 }, size, { width: 30, height: 30 })).toEqual({ x: 6, y: 6 });
  });
});
