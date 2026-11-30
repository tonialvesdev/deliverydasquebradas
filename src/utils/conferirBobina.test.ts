import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../services/api/client';
import { conferirBobina, conferirBobinaDeNovo, loadPrintSettings, printerSettingsKey } from './thermalPrint';

/** Bobina conferida pelo driver do Windows (app 0.4.21 em diante), com o app e o armazenamento simulados. */
describe('bobina conferida pelo driver', () => {
  const memoria = new Map<string, string>();
  const guardar = (valor: object) => memoria.set(printerSettingsKey('loja'), JSON.stringify(valor));

  beforeEach(() => {
    memoria.clear();
    conferirBobinaDeNovo();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (chave: string) => memoria.get(chave) ?? null,
        setItem: (chave: string, valor: string) => void memoria.set(chave, String(valor)),
        removeItem: (chave: string) => void memoria.delete(chave)
      },
      maispedidoDesktop: {
        // Térmica de 58 mm instalada com o driver de 80 mm: o driver diz 80.
        verificarImpressora: async () => ({
          printers: [{ name: 'POS-80', displayName: 'POS-80', paper: 80 }],
          ports: [],
          usbWithoutPort: [],
          usbPrinterPorts: [],
          networkPrinters: []
        }),
        versao: async () => '0.4.23'
      }
    });
    vi.spyOn(api, 'reportPrinterStatus').mockResolvedValue({ ok: true } as never);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('largura nunca confirmada: passa a ser a do driver', async () => {
    const antes = { connection: 'port' as const, port: 'printer:POS-80', characters: 32 };
    guardar(antes);
    await conferirBobina('loja', antes);
    expect(loadPrintSettings('loja')).toMatchObject({
      characters: 48,
      paperDetected: 80,
      paperConfirmed: true
    });
    expect(loadPrintSettings('loja').paperAutoFixedAt).toBeTruthy();
  });

  it('largura que a loja confirmou nunca é trocada: só registra o que o driver diz', async () => {
    const antes = { connection: 'port' as const, port: 'printer:POS-80', characters: 32, paperConfirmed: true };
    guardar(antes);
    await conferirBobina('loja', antes);
    const depois = loadPrintSettings('loja');
    expect(depois).toMatchObject({ characters: 32, paperDetected: 80, paperConfirmed: true });
    expect(depois.paperAutoFixedAt).toBeUndefined();
    // O admin recebe a diferença (comanda em 58, driver em 80) para o suporte decidir.
    expect(api.reportPrinterStatus).toHaveBeenCalledWith(expect.objectContaining({ paperMm: 58, driverPaperMm: 80 }));
  });

  it('confere uma vez por abertura e não mexe se a impressora mudou no meio', async () => {
    const antes = { connection: 'port' as const, port: 'printer:POS-80', characters: 32 };
    guardar({ ...antes, port: 'COM3' });
    await conferirBobina('loja', antes);
    expect(loadPrintSettings('loja')).toEqual({ ...antes, port: 'COM3' });
    guardar(antes);
    await conferirBobina('loja', antes);
    expect(loadPrintSettings('loja')).toEqual(antes);
  });
});
