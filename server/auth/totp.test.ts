import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, matchTotp, otpauthUri, totp, totpStep } from './totp';

// Segredo dos vetores de teste das RFCs 4226 e 6238 (SHA-1): "12345678901234567890" em ASCII.
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('HOTP (RFC 4226)', () => {
  it('bate com os vetores do apêndice D', () => {
    const esperados = [
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
      '399871',
      '520489'
    ];
    esperados.forEach((codigo, contador) => expect(hotp(RFC_SECRET, contador)).toBe(codigo));
  });
});

describe('TOTP (RFC 6238, SHA-1)', () => {
  // Os vetores da RFC têm 8 dígitos; com 6, o código é o final deles (mesmo truncamento, módulo 10^6).
  const vetores: [number, string][] = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130']
  ];

  it('bate com os vetores do apêndice B em 8 dígitos', () => {
    for (const [segundos, codigo] of vetores) expect(totp(RFC_SECRET, segundos * 1000, 8)).toBe(codigo);
  });

  it('em 6 dígitos (o que o Delivery das Quebradas usa) dá o final do vetor', () => {
    for (const [segundos, codigo] of vetores) expect(totp(RFC_SECRET, segundos * 1000)).toBe(codigo.slice(-6));
  });

  it('aceita um passo de 30 s antes e depois, e não mais que isso', () => {
    const agora = 1_700_000_000_000;
    const passo = totpStep(agora);
    const codigoDo = (deslocamento: number) => hotp(RFC_SECRET, passo + deslocamento);
    expect(matchTotp(RFC_SECRET, codigoDo(0), agora)).toBe(passo);
    expect(matchTotp(RFC_SECRET, codigoDo(-1), agora)).toBe(passo - 1);
    expect(matchTotp(RFC_SECRET, codigoDo(1), agora)).toBe(passo + 1);
    expect(matchTotp(RFC_SECRET, codigoDo(-2), agora)).toBeNull();
    expect(matchTotp(RFC_SECRET, codigoDo(2), agora)).toBeNull();
    expect(matchTotp(RFC_SECRET, '12345', agora)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'abcdef', agora)).toBeNull();
  });

  it('não aceita de novo um passo já usado (anti-replay)', () => {
    const agora = 1_700_000_000_000;
    const passo = totpStep(agora);
    const codigo = hotp(RFC_SECRET, passo);
    expect(matchTotp(RFC_SECRET, codigo, agora, passo)).toBeNull();
    // Nem o do passo anterior, depois de usado o atual.
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, passo - 1), agora, passo)).toBeNull();
    // O próximo continua valendo.
    expect(matchTotp(RFC_SECRET, hotp(RFC_SECRET, passo + 1), agora, passo)).toBe(passo + 1);
  });
});

describe('segredo e QR Code', () => {
  it('base32 vai e volta (RFC 4648)', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq').equals(RFC_SECRET)).toBe(true);
    expect(() => base32Decode('1111')).toThrow();
  });

  it('monta o endereço otpauth com o emissor Delivery das Quebradas', () => {
    const uri = otpauthUri('GEZDGNBVGY3TQOJQ', 'ana@loja.com');
    expect(uri.startsWith('otpauth://totp/Delivery%20das%20Quebradas:ana%40loja.com?')).toBe(true);
    const params = new URL(uri).searchParams;
    expect(params.get('secret')).toBe('GEZDGNBVGY3TQOJQ');
    expect(params.get('issuer')).toBe('Delivery das Quebradas');
    expect(params.get('digits')).toBe('6');
    expect(params.get('period')).toBe('30');
  });
});
