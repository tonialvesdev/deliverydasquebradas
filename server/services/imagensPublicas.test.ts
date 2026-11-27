import { describe, expect, it } from 'vitest';
import { decodeDataImage, imageVersion, publicImageUrl } from './imagensPublicas';

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('fotos do cardápio digital por endereço', () => {
  it('foto guardada como texto vira um endereço com a versão', () => {
    const url = publicImageUrl('pizzaria do zé', 'produto', 'p1', png);
    expect(url).toBe(`/api/storefront/public/pizzaria%20do%20z%C3%A9/imagem/produto/p1?v=${imageVersion(png)}`);
  });

  it('foto nova tem versão nova (o navegador não mostra a antiga)', () => {
    const outra = png.replace('awAAAABJRU5ErkJggg==', 'bwAAAABJRU5ErkJggg==');
    expect(imageVersion(outra)).not.toBe(imageVersion(png));
  });

  it('endereço comum e foto vazia ficam como estão; SVG e texto não são servidos', () => {
    expect(publicImageUrl('loja', 'logo', 'loja', 'https://exemplo.com/logo.png')).toBe('https://exemplo.com/logo.png');
    expect(publicImageUrl('loja', 'logo', 'loja', undefined)).toBeUndefined();
    expect(decodeDataImage('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull();
    expect(decodeDataImage('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
  });

  it('devolve os bytes e o tipo da foto', () => {
    const image = decodeDataImage(png);
    expect(image?.type).toBe('image/png');
    expect(image?.body.subarray(1, 4).toString()).toBe('PNG');
  });
});

describe('fotos da loja guardadas na memória', () => {
  it('lê o cardápio uma vez e serve todas as fotos da loja, até vencer', async () => {
    const { guardarFotosDaLoja, fotosGuardadas } = await import('./imagensPublicas');
    const agora = 1_000_000;
    const fotos = guardarFotosDaLoja(
      'loja-x',
      [{ id: 'p1', image: png }, { id: 'p2' }, { id: 'p3', image: 'https://x/y.png' }],
      agora
    );
    expect([...fotos.keys()]).toEqual(['p1']);
    expect(fotos.get('p1')?.version).toBe(imageVersion(png));
    expect(fotosGuardadas('loja-x', agora + 60_000)?.get('p1')?.type).toBe('image/png');
    expect(fotosGuardadas('loja-x', agora + 6 * 60_000)).toBeNull();
    expect(fotosGuardadas('outra-loja', agora)).toBeNull();
  });
});
