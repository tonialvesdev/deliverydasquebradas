import { describe, expect, it } from 'vitest';
import { eased, fileSlug, fitText, readableOn, recorderFormat, wrapLines } from './videoReel';
import { ORDER_MILESTONES, reachedMilestone } from './marcos';

/** Cada letra mede 10 por tamanho 10: dá para prever onde o texto quebra. */
const medir = (texto: string) => texto.length * 10;
const medirEm = (tamanho: number) => (texto: string) => texto.length * tamanho;

describe('texto do vídeo', () => {
  it('quebra sem cortar palavras', () => {
    expect(wrapLines(medir, 'Pizza de calabresa grande', 100, 3)).toEqual(['Pizza de', 'calabresa', 'grande']);
  });

  it('avisa quando não cabe', () => {
    expect(wrapLines(medir, 'Pizza de calabresa grande', 100, 2)).toBeNull();
    expect(wrapLines(medir, 'Supercalifragilistico', 100, 3)).toBeNull();
  });

  it('usa o maior tamanho que cabe', () => {
    expect(fitText(medirEm, 'Pizza grande', 600, 1, [100, 50])).toEqual({ size: 50, lines: ['Pizza grande'] });
  });

  it('texto vazio não vira linha faltando: o vídeo não pode escrever "undefined"', () => {
    expect(fitText(medirEm, '   ', 600, 1, [100, 50])).toEqual({ size: 100, lines: [''] });
  });

  it('nome longo demais termina em reticências, sem cortar palavra', () => {
    const { lines } = fitText(medirEm, 'Pizza de calabresa com muita cebola', 200, 1, [10]);
    expect(lines).toEqual(['Pizza de calabresa…']);
  });

  it('palavra única gigante é encurtada, sem estourar o vídeo nem travar', () => {
    const { lines } = fitText(medirEm, 'Supercalifragilisticoexpialidoce', 100, 1, [10]);
    expect(lines[0].endsWith('…')).toBe(true);
    expect(Array.from(lines[0]).length).toBe(13);
  });
});

describe('movimento do vídeo', () => {
  it('cada instante tem um único valor: antes, durante e depois', () => {
    expect(eased(0, 1, 2)).toBe(0);
    expect(eased(3, 1, 2)).toBe(1);
    expect(eased(99, 1, 2)).toBe(1);
    expect(eased(2, 1, 2)).toBe(eased(2, 1, 2));
    expect(eased(2, 1, 2)).toBeGreaterThan(0.5);
  });
});

describe('formato de gravação', () => {
  it('prefere MP4, que é o que as redes aceitam', () => {
    expect(recorderFormat(() => true)).toMatchObject({ extension: 'mp4' });
  });

  it('sem MP4, grava em WebM e informa a extensão certa', () => {
    expect(recorderFormat((tipo) => tipo.startsWith('video/webm'))).toMatchObject({ extension: 'webm' });
  });

  it('sem nenhum formato, devolve null', () => {
    expect(recorderFormat(() => false)).toBeNull();
  });
});

describe('detalhes', () => {
  it('escolhe a cor do texto que dá para ler', () => {
    expect(readableOn('#ffd11a')).toBe('#101014');
    expect(readableOn('#14213d')).toBe('#ffffff');
    expect(readableOn('invalida')).toBe('#ffffff');
  });

  it('nome do arquivo sem acentos nem símbolos', () => {
    expect(fileSlug('Açaí 500ml & Granola!')).toBe('acai-500ml-granola');
    expect(fileSlug('***')).toBe('video');
  });
});

describe('marcos de pedidos', () => {
  it('só comemora o que já foi alcançado, sem arredondar para cima', () => {
    expect(reachedMilestone(0)).toBeNull();
    expect(reachedMilestone(99)).toBeNull();
    expect(reachedMilestone(100)).toBe(100);
    expect(reachedMilestone(999)).toBe(500);
    expect(reachedMilestone(1000)).toBe(1000);
    expect(reachedMilestone(9_999_999)).toBe(ORDER_MILESTONES.at(-1));
  });
});
