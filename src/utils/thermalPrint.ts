/** Preferências de impressão guardadas na tela Impressora (por estabelecimento, neste computador). */
export type DirectPrintSettings = {
  characters?: number;
  deviceName?: string;
  directPrint?: boolean;
  /** Este computador imprime as comandas automáticas (app desktop). */
  autoPrintStation?: boolean;
};

export const printerSettingsKey = (businessId: string) => `maispedido_thermal_printer_${businessId}`;

export function loadPrintSettings(businessId: string): DirectPrintSettings {
  try {
    return JSON.parse(window.localStorage.getItem(printerSettingsKey(businessId)) || '{}') as DirectPrintSettings;
  } catch {
    return {};
  }
}

/** Identifica este computador na fila de impressão: a reserva de cada comanda é feita em nome dele. */
export function printStationId(businessId: string) {
  const key = `maispedido_print_station_${businessId}`;
  try {
    const saved = window.localStorage.getItem(key);
    if (saved) return saved;
    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return `sem-armazenamento-${businessId}`;
  }
}

/** O app desktop consegue imprimir direto, sem a janela de impressão. */
export const canPrintDirectly = () => typeof window !== 'undefined' && Boolean(window.maispedidoDesktop?.imprimir);

/**
 * Imprime um documento HTML (sem scripts). No app desktop com "imprimir direto"
 * ligado, vai para a impressora escolhida sem perguntar; senão, abre a janela de
 * impressão do navegador. Devolve a mensagem de erro, ou null se deu certo.
 */
export async function printHtml(
  html: string,
  settings: DirectPrintSettings,
  windowName: string
): Promise<string | null> {
  if (settings.directPrint && window.maispedidoDesktop?.imprimir) {
    const result = await window.maispedidoDesktop.imprimir(html, settings.deviceName);
    return result.ok ? null : result.message || 'A impressora não respondeu.';
  }
  const popup = window.open('', windowName, 'width=480,height=720');
  if (!popup) return 'O navegador bloqueou a janela de impressão. Permita pop-ups para este sistema.';
  popup.document.write(html);
  popup.document.close();
  // Comandado daqui, sem <script> na janela: ela herda a CSP do sistema, que bloqueia script embutido.
  const print = () => {
    popup.focus();
    popup.print();
  };
  popup.onafterprint = () => popup.close();
  if (popup.document.readyState === 'complete') print();
  else popup.addEventListener('load', print, { once: true });
  return null;
}
