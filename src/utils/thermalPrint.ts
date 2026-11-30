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
  /** Comando de corte que o teste da impressora confirmou (vale mais que o modelo escolhido). */
  cutCommand?: CutCommand;
  drawer?: 'disabled' | 'pin2' | 'pin5';
  extraLines?: number;
  /** Letra maior na comanda. */
  largeText?: boolean;
  /** A largura da bobina foi confirmada (teste da impressora ou escolha na tela Impressora). */
  paperConfirmed?: boolean;
  /**
   * Como a imagem da comanda vai para a impressora: o padrão (GS v 0) ou o modo de compatibilidade (ESC *),
   * que as térmicas mais simples entendem quando o padrão sai com símbolos.
   */
  rasterMode?: 'gs-v-0' | 'esc-star';
  /** Bobina que o driver do Windows informa (58 ou 80 mm), conferida pelo app (0.4.21 em diante). */
  paperDetected?: 58 | 80;
  /** O sistema corrigiu sozinho a largura para a do driver (a comanda saía cortada ou estreita). */
  paperAutoFixedAt?: string;
};

type DesktopFound = Awaited<ReturnType<NonNullable<NonNullable<Window['maispedidoDesktop']>['verificarImpressora']>>>;

/** Nome da fila do Windows em uso: "printer:POS-58" (envio direto) ou a impressora do Windows. */
export const queueNameOf = (settings: Pick<DirectPrintSettings, 'connection' | 'port' | 'deviceName'>) =>
  settings.connection === 'port' && settings.port?.startsWith('printer:')
    ? settings.port.slice(8)
    : settings.connection === 'windows'
      ? (settings.deviceName ?? '')
      : '';

/** Bobina de uma fila do Windows pelo papel do driver: 32 colunas (58 mm), 48 (80 mm) ou undefined. */
export function paperFromDriver(found: Pick<DesktopFound, 'printers'> | null | undefined, queue: string) {
  const paper = found?.printers.find((printer) => printer.name === queue)?.paper;
  return paper === 58 ? (32 as const) : paper === 80 ? (48 as const) : undefined;
}

/** O app desktop instalado sabe mandar a comanda no modo de compatibilidade (versão 0.4.15 em diante). */
export const supportsCompatibilityMode = () =>
  typeof window !== 'undefined' && Boolean(window.maispedidoDesktop?.recursosImpressao?.includes('compatibilidade'));

/** Há uma impressora escolhida neste computador, mas a largura da bobina nunca foi confirmada. */
export const paperNeedsConfirmation = (settings: DirectPrintSettings) =>
  !settings.paperConfirmed &&
  Boolean(
    (settings.connection === 'port' && settings.port) || (settings.connection === 'windows' && settings.deviceName)
  );

export const printerSettingsKey = (businessId: string) => `maispedido_thermal_printer_${businessId}`;

export function loadPrintSettings(businessId: string): DirectPrintSettings {
  try {
    return JSON.parse(window.localStorage.getItem(printerSettingsKey(businessId)) || '{}') as DirectPrintSettings;
  } catch {
    return {};
  }
}

/** Marca reconhecida pelo código USB -> modelo da lista (define o comando de corte). */
export const MODEL_BY_BRAND: Record<string, string> = {
  Bematech: 'Bematech MP-4200 TH',
  Epson: 'Epson TM-T20X',
  Elgin: 'Elgin i9'
};
/** Impressoras do Windows que não são térmicas. */
export const NOT_THERMAL = /pdf|xps|onenote|fax|anydesk|send to|enviar para/i;
/** Filas do Windows que parecem térmicas ESC/POS: recebem a comanda direto (RAW), com acentos certos e corte. */
export const LOOKS_THERMAL =
  /bematech|epson tm|tm-t|elgin|\bi[789]\b|daruma|dr ?\d{3}|tanca|knup|sweda|bixolon|star|gertec|control ?id|jetway|\bpos\b|pos-?\d|t[ée]rmica|termica|thermal|80 ?mm|58 ?mm|generic|text only|maispedidos/i;
export function modelFromName(name: string) {
  const brand = Object.keys(MODEL_BY_BRAND).find((item) => name.toLowerCase().includes(item.toLowerCase()));
  return brand ? MODEL_BY_BRAND[brand] : 'Outra térmica ESC/POS';
}

/** Largura da bobina pelo nome da impressora ("POS-58", "POS58 Printer", "XP-80C"): 32 colunas (58 mm) ou 48 (80 mm). */
export function paperFromName(name: string): 32 | 48 | undefined {
  if (/(^|\D)58(\D|$)|5890|58 ?mm/i.test(name)) return 32;
  if (/(^|\D)80(\D|$)|80 ?mm/i.test(name)) return 48;
  return undefined;
}

/**
 * Bobina de uma impressora achada sozinha: pelo nome; se não disser, as marcas conhecidas (Bematech, Epson,
 * Elgin) são de 80 mm. Uma desconhecida começa na de 58 mm: a comanda estreita sai inteira em qualquer bobina,
 * já a larga numa impressora de 58 mm sai cortada ou com símbolos. O teste da impressora confirma a largura.
 */
export function guessPaper(name: string, brand = ''): 32 | 48 {
  return paperFromName(name) ?? (MODEL_BY_BRAND[brand] || paperFromName(brand) === 48 ? 48 : 32);
}

/**
 * No app desktop, sem impressora escolhida: procura a térmica ligada (cabo USB/serial ou fila térmica do Windows),
 * guarda a escolha e devolve a configuração. Assim o "Imprimir" funciona mesmo antes de alguém abrir a tela Impressora.
 */
export async function ensureDesktopPrinter(businessId: string): Promise<DirectPrintSettings> {
  const settings = loadPrintSettings(businessId);
  const desktop = typeof window !== 'undefined' ? window.maispedidoDesktop : undefined;
  if (!desktop?.imprimirNaPorta || !desktop.verificarImpressora) return settings;
  if ((settings.connection === 'port' && settings.port) || (settings.connection === 'windows' && settings.deviceName)) {
    void conferirBobina(businessId, settings).catch(() => undefined);
    return settings;
  }
  const found = await desktop.verificarImpressora().catch(() => null);
  if (!found) return settings;
  const usb = found.ports.find((port) => port.usb && port.brand) ?? found.ports.find((port) => port.usb);
  const queue = found.printers.find((printer) => !NOT_THERMAL.test(printer.name) && LOOKS_THERMAL.test(printer.name));
  const next: DirectPrintSettings | null = usb
    ? {
        ...settings,
        connection: 'port',
        port: usb.port,
        model: MODEL_BY_BRAND[usb.brand] ?? (usb.brand ? 'Outra térmica ESC/POS' : settings.model),
        characters: settings.characters ?? guessPaper(usb.name, usb.brand)
      }
    : queue
      ? {
          ...settings,
          connection: 'port',
          port: `printer:${queue.name}`,
          model: modelFromName(queue.name),
          characters:
            settings.characters ??
            paperFromDriver(found, queue.name) ??
            guessPaper(queue.name, modelFromName(queue.name).split(' ')[0]),
          paperDetected: queue.paper ?? undefined
        }
      : null;
  if (!next) return settings;
  try {
    window.localStorage.setItem(printerSettingsKey(businessId), JSON.stringify(next));
  } catch {
    // Sem armazenamento: imprime agora e procura de novo na próxima.
  }
  return next;
}

/** A bobina é conferida uma vez por abertura do sistema (o app lê o driver do Windows em segundo plano). */
let bobinaConferida = false;

/**
 * Impressora já escolhida: confere uma vez a bobina pelo driver do Windows, em segundo plano (a comanda não espera
 * a busca, que procura também impressoras na rede). Se a largura nunca foi confirmada e o driver diz outra (58 mm
 * com a comanda em 80, que sai cortada, ou o contrário), corrige sozinho e guarda. A largura que a loja confirmou
 * (teste da impressora ou escolha na tela Impressora) nunca é trocada: há térmicas de 58 mm instaladas com o driver
 * "POS-80". A diferença só fica registrada e aparece no admin. Uma impressora ligada direto na porta (sem fila do
 * Windows) não informa a bobina.
 */
export async function conferirBobina(businessId: string, settings: DirectPrintSettings): Promise<void> {
  const queue = queueNameOf(settings);
  if (bobinaConferida || !queue || !window.maispedidoDesktop?.verificarImpressora) return;
  bobinaConferida = true;
  const found = await window.maispedidoDesktop.verificarImpressora().catch(() => null);
  const driver = paperFromDriver(found, queue);
  if (!driver) return;
  // Relê o que está guardado: outra comanda pode ter mudado a porta enquanto o driver era lido.
  const latest = loadPrintSettings(businessId);
  if (queueNameOf(latest) !== queue) return;
  const fix = !latest.paperConfirmed && latest.characters !== driver;
  const next: DirectPrintSettings = {
    ...latest,
    paperDetected: driver === 32 ? 58 : 80,
    ...(fix ? { characters: driver, paperConfirmed: true, paperAutoFixedAt: new Date().toISOString() } : {})
  };
  try {
    window.localStorage.setItem(printerSettingsKey(businessId), JSON.stringify(next));
  } catch {
    // Sem armazenamento: confere de novo na próxima abertura.
  }
  await reportPrinterStatus(businessId, next);
}

/** Só para os testes: a próxima comanda confere a bobina de novo. */
export const conferirBobinaDeNovo = () => {
  bobinaConferida = false;
};

/**
 * Conta ao servidor como está a impressora deste computador (o suporte vê no admin). Uma vez por dia, ou na hora
 * quando algo muda. Falhar aqui nunca atrapalha a impressão.
 */
export async function reportPrinterStatus(businessId: string, settings: DirectPrintSettings) {
  const name = queueNameOf(settings) || settings.port || settings.deviceName || '';
  if (!name) return;
  const status = {
    name,
    connection: settings.connection ?? ('' as const),
    paperMm: (receiptWidthDots(settings) === 384 ? 58 : 80) as 58 | 80,
    driverPaperMm: settings.paperDetected,
    autoFixedAt: settings.paperAutoFixedAt,
    appVersion: (await window.maispedidoDesktop?.versao?.().catch(() => undefined)) || undefined
  };
  const key = `maispedido_printer_status_${businessId}`;
  const signature = JSON.stringify(status);
  try {
    const last = JSON.parse(window.localStorage.getItem(key) || '{}') as { signature?: string; at?: number };
    if (last.signature === signature && Date.now() - (last.at ?? 0) < 86_400_000) return;
    window.localStorage.setItem(key, JSON.stringify({ signature, at: Date.now() }));
  } catch {
    // Sem armazenamento: manda mesmo assim.
  }
  void api.reportPrinterStatus(status).catch(() => undefined);
}

/** Largura útil em pontos: bobina de 58 mm (32 colunas) tem 384; a de 80 mm, 576. */
export function receiptWidthDots(settings: Pick<DirectPrintSettings, 'characters' | 'port' | 'deviceName' | 'model'>) {
  if (settings.characters === 32) return 384;
  if (settings.characters === 48) return 576;
  // Largura nunca escolhida (impressora achada sozinha): deduz pelo nome em vez de supor a de 80 mm.
  const name = (settings.port ?? '').replace(/^printer:/, '') || settings.deviceName || '';
  if (!name && !settings.model) return 576;
  return guessPaper(name, (settings.model ?? '').split(' ')[0]) === 32 ? 384 : 576;
}

/**
 * Comando de corte de cada modelo. A Bematech ignora o corte padrão (GS V) e corta com ESC i;
 * as outras térmicas ESC/POS usam GS V (total ou parcial).
 */
export type CutCommand = 'esc-i' | 'gs-v-0' | 'gs-v-1' | 'gs-v-66' | 'esc-m' | 'none';
/** Ordem em que o teste da impressora tenta cortar o papel (o primeiro é o do modelo). */
export const CUT_COMMANDS: Exclude<CutCommand, 'none'>[] = ['esc-i', 'gs-v-0', 'gs-v-66', 'gs-v-1', 'esc-m'];

export function cutCommand(settings: Pick<DirectPrintSettings, 'model' | 'cut' | 'cutCommand'>): CutCommand {
  if (settings.cut === 'none') return 'none';
  if (settings.cutCommand) return settings.cutCommand;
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
  windowName: string,
  /** Para guardar a porta nova quando a impressora volta em outra porta. */
  businessId?: string
): Promise<string | null> {
  if (settings.connection === 'port' && settings.port && window.maispedidoDesktop?.imprimirNaPorta) {
    const result = await window.maispedidoDesktop.imprimirNaPorta({
      html,
      port: settings.port,
      widthDots: receiptWidthDots(settings),
      cut: cutCommand(settings),
      drawer: settings.drawer ?? 'disabled',
      extraLines: settings.extraLines ?? 0,
      modo: settings.rasterMode === 'esc-star' ? 'esc-star' : 'gs-v-0'
    });
    // A impressora voltou em outra porta (COM3 → COM4): guarda a nova para as próximas comandas.
    if (result.ok && result.port && result.port !== settings.port && businessId) {
      try {
        const key = printerSettingsKey(businessId);
        const saved = JSON.parse(window.localStorage.getItem(key) || '{}') as DirectPrintSettings;
        window.localStorage.setItem(key, JSON.stringify({ ...saved, port: result.port }));
      } catch {
        // sem armazenamento: a próxima comanda procura de novo
      }
    }
    return result.ok ? null : result.message || 'A impressora não respondeu.';
  }
  if (window.maispedidoDesktop?.imprimir) {
    if (!settings.deviceName && !settings.directPrint)
      return 'Nenhuma impressora encontrada. Confira se ela está ligada e com o cabo no computador, e use "Verificar impressora" em Configurações → Impressora.';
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
