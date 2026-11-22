import { api } from '../services/api/client';

/** Preferências de impressão guardadas na tela Impressora (por estabelecimento, neste computador). */
export type DirectPrintSettings = {
  /** Modelo escolhido: define o comando de corte na impressão direta pela porta. */
  model?: string;
  characters?: number;
  deviceName?: string;
  directPrint?: boolean;
  /** Este computador imprime as comandas automáticas (app desktop). */
  autoPrintStation?: boolean;
  /** Como a impressora está ligada: pelo driver do Windows ou direto na porta (USB/serial), sem driver. */
  connection?: 'windows' | 'port';
  /** Porta da impressora, por exemplo COM3 (só com `connection: 'port'`). */
  port?: string;
  cut?: 'partial' | 'full' | 'none';
  drawer?: 'disabled' | 'pin2' | 'pin5';
  extraLines?: number;
  /** Letra maior na comanda. */
  largeText?: boolean;
};

export const printerSettingsKey = (businessId: string) => `maispedido_thermal_printer_${businessId}`;

export function loadPrintSettings(businessId: string): DirectPrintSettings {
  try {
    return JSON.parse(window.localStorage.getItem(printerSettingsKey(businessId)) || '{}') as DirectPrintSettings;
  } catch {
    return {};
  }
}

/** Largura útil em pontos: bobina de 58 mm (32 colunas) tem 384; a de 80 mm, 576. */
export const receiptWidthDots = (settings: Pick<DirectPrintSettings, 'characters'>) =>
  settings.characters === 32 ? 384 : 576;

/**
 * Comando de corte de cada modelo. A Bematech ignora o corte padrão (GS V) e corta com ESC i;
 * as outras térmicas ESC/POS usam GS V (total ou parcial).
 */
export function cutCommand(
  settings: Pick<DirectPrintSettings, 'model' | 'cut'>
): 'esc-i' | 'gs-v-0' | 'gs-v-1' | 'none' {
  if (settings.cut === 'none') return 'none';
  if (/bematech/i.test(settings.model ?? 'Bematech')) return 'esc-i';
  return settings.cut === 'partial' ? 'gs-v-1' : 'gs-v-0';
}

/* ---------- logo da comanda ---------- */

const logoKey = (businessId: string) => `maispedido_receipt_logo_${businessId}`;
const LOGO_TTL_MS = 5 * 60_000;
const logoCache = new Map<string, { at: number; logo: string }>();

/** Guarda a logo que acabou de ser salva, para a próxima comanda já sair com ela. */
export function rememberReceiptLogo(businessId: string, logo: string) {
  logoCache.set(businessId, { at: Date.now(), logo });
  try {
    window.localStorage.setItem(logoKey(businessId), logo);
  } catch {
    // Sem espaço no navegador: a logo vem do servidor na próxima vez.
  }
}

/**
 * A logo da loja para a comanda. Vem do servidor (vale para todos os computadores) e fica guardada aqui:
 * sem conexão, a comanda sai com a última logo conhecida.
 */
export async function receiptLogo(businessId: string): Promise<string> {
  const cached = logoCache.get(businessId);
  if (cached && Date.now() - cached.at < LOGO_TTL_MS) return cached.logo;
  try {
    const { logo = '' } = await api.printSettings();
    rememberReceiptLogo(businessId, logo);
    return logo;
  } catch {
    try {
      return window.localStorage.getItem(logoKey(businessId)) || '';
    } catch {
      return '';
    }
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

/** O app desktop consegue imprimir direto na porta da impressora (sem driver). */
export const canPrintToPort = () => typeof window !== 'undefined' && Boolean(window.maispedidoDesktop?.imprimirNaPorta);

/**
 * Imprime um documento HTML (sem scripts). No app desktop:
 * - com a impressora ligada na porta, a comanda vira imagem e sai direto, com corte e gaveta;
 * - com "imprimir direto" ligado, vai para a impressora do Windows sem perguntar.
 * Senão, abre a janela de impressão do navegador. Devolve a mensagem de erro, ou null se deu certo.
 */
export async function printHtml(
  html: string,
  settings: DirectPrintSettings,
  windowName: string
): Promise<string | null> {
  if (settings.connection === 'port' && settings.port && window.maispedidoDesktop?.imprimirNaPorta) {
    const result = await window.maispedidoDesktop.imprimirNaPorta({
      html,
      port: settings.port,
      widthDots: receiptWidthDots(settings),
      cut: cutCommand(settings),
      drawer: settings.drawer ?? 'disabled',
      extraLines: settings.extraLines ?? 0
    });
    return result.ok ? null : result.message || 'A impressora não respondeu.';
  }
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
