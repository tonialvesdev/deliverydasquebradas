import { describe, expect, it } from 'vitest';
import { celula } from './AssinaturasExtras';

describe('planilhas do painel de Assinaturas', () => {
  it('texto que viraria fórmula no Excel fica só texto', () => {
    expect(celula('=HYPERLINK("http://golpe","clique")')).toBe(`"'=HYPERLINK(""http://golpe"",""clique"")"`);
    expect(celula('+5521999990000')).toBe("'+5521999990000");
    expect(celula('-cmd')).toBe("'-cmd");
    expect(celula('@SOMA(A1)')).toBe("'@SOMA(A1)");
  });

  it('números com vírgula; ponto e vírgula, aspas e quebras de linha entre aspas', () => {
    expect(celula(-12.5)).toBe('-12,50');
    expect(celula(129.9)).toBe('129,90');
    expect(celula('Pizzaria; Bar')).toBe('"Pizzaria; Bar"');
    expect(celula('Linha 1\r\nLinha 2')).toBe('"Linha 1\r\nLinha 2"');
    expect(celula('Açaí da Ana')).toBe('Açaí da Ana');
  });
});
