import { describe, expect, it } from 'vitest';
import { isShortMapLink, pointFromMapLink } from './linkDoMapa';

describe('ponto pelo link do Google Maps', () => {
  it('lê o ponto marcado, o centro, a busca e coordenadas soltas', () => {
    expect(
      pointFromMapLink(
        'https://www.google.com/maps/place/Estr.+da+Covanca/@-22.9201,-43.3399,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-22.9137!4d-43.3473'
      )
    ).toEqual([-22.9137, -43.3473]);
    expect(pointFromMapLink('https://www.google.com/maps/@-22.9201,-43.3399,17z')).toEqual([-22.9201, -43.3399]);
    expect(pointFromMapLink('https://maps.google.com/?q=-22.91,-43.34')).toEqual([-22.91, -43.34]);
    expect(pointFromMapLink('-22.9137, -43.3473')).toEqual([-22.9137, -43.3473]);
    expect(pointFromMapLink('Rua das Flores, 10')).toBeNull();
    expect(pointFromMapLink('200, 300')).toBeNull();
  });

  it('reconhece o link curto do botão Compartilhar', () => {
    expect(isShortMapLink('https://maps.app.goo.gl/AbC123xyz')).toBe(true);
    expect(isShortMapLink('https://example.com/maps')).toBe(false);
  });
});
