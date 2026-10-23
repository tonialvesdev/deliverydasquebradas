/** Preferências de impressão guardadas na tela Impressora (por estabelecimento, neste computador). */
export type DirectPrintSettings = { characters?: number; deviceName?: string; directPrint?: boolean };

export const printerSettingsKey = (businessId: string) => `maispedido_thermal_printer_${businessId}`;

export function loadPrintSettings(businessId: string): DirectPrintSettings {
  try {
    return JSON.parse(window.localStorage.getItem(printerSettingsKey(businessId)) || '{}') as DirectPrintSettings;
  } catch {
    return {};
  }
}

/** O app desktop consegue imprimir direto, sem a janela de impressão. */
export const canPrintDirectly = () => typeof window !== 'undefined' && Boolean(window.maispedidoDesktop?.imprimir);

/**
 * Imprime um documento HTML (sem scripts). No app desktop com "imprimir direto"
 * ligado, vai para a impressora escolhida sem perguntar; senão, abre a janela de
 * impressão do navegador. Devolve a mensagem de erro, ou null se deu certo.
 */
export async function printHtml(html: string, settings: DirectPrintSettings, windowName: string): Promise<string | null> {
  if (settings.directPrint && window.maispedidoDesktop?.imprimir) {
    const result = await window.maispedidoDesktop.imprimir(html, settings.deviceName);
    return result.ok ? null : result.message || 'A impressora não respondeu.';
  }
  const popup = window.open('', windowName, 'width=480,height=720');
  if (!popup) return 'O navegador bloqueou a janela de impressão. Permita pop-ups para este sistema.';
  popup.document.write(html.replace('</body>', '<script>onload=()=>{print();onafterprint=()=>close()}<\/script></body>'));
  popup.document.close();
  return null;
}
