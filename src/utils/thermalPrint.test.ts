import { describe, expect, it } from 'vitest';
import { guessPaper, paperFromName, paperNeedsConfirmation, receiptWidthDots } from './thermalPrint';

describe('largura da bobina', () => {
  it('reconhece 58 mm e 80 mm pelo nome da impressora', () => {
    expect(paperFromName('POS-58')).toBe(32);
    expect(paperFromName('POS58 Printer')).toBe(32);
    expect(paperFromName('XP-58IIH')).toBe(32);
    expect(paperFromName('POS-5890K')).toBe(32);
    expect(paperFromName('XP-80C')).toBe(48);
    expect(paperFromName('Impressora térmica 80mm')).toBe(48);
    expect(paperFromName('EPSON TM-T20X')).toBeUndefined();
  });

  it('marca conhecida é de 80 mm; desconhecida começa na de 58 mm (sai inteira em qualquer bobina)', () => {
    expect(guessPaper('EPSON TM-T20X', 'Epson')).toBe(48);
    expect(guessPaper('COM3', 'Outra')).toBe(32);
    expect(guessPaper('LUOGAO', '')).toBe(32);
  });

  it('a largura escolhida vale mais que o nome; sem escolha, deduz pela impressora', () => {
    expect(receiptWidthDots({ characters: 48, port: 'printer:POS-58' })).toBe(576);
    expect(receiptWidthDots({ characters: 32 })).toBe(384);
    expect(receiptWidthDots({ port: 'printer:POS-58', model: 'Outra térmica ESC/POS' })).toBe(384);
    expect(receiptWidthDots({ port: 'COM4', model: 'Bematech MP-4200 TH' })).toBe(576);
    // Navegador, sem impressora nenhuma configurada: continua a de 80 mm.
    expect(receiptWidthDots({})).toBe(576);
  });
});

describe('confirmar a bobina', () => {
  it('pede a confirmação só com impressora escolhida e largura ainda não confirmada', () => {
    expect(paperNeedsConfirmation({})).toBe(false);
    expect(paperNeedsConfirmation({ connection: 'port', port: 'COM3' })).toBe(true);
    expect(paperNeedsConfirmation({ connection: 'windows', deviceName: 'POS-58' })).toBe(true);
    expect(paperNeedsConfirmation({ connection: 'port', port: 'COM3', paperConfirmed: true })).toBe(false);
  });
});
