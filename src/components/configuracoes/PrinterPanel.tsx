import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';
import { api, type PrintSettingsView } from '../../services/api/client';
import type { OrderSource, PrintJob } from '../../types';
import {
  paperFromDriver,
  canPrintDirectly,
  canPrintToPort,
  printHtml,
  supportsCompatibilityMode,
  LOOKS_THERMAL,
  MODEL_BY_BRAND,
  modelFromName,
  guessPaper,
  receiptWidthDots,
  NOT_THERMAL,
  printerSettingsKey,
  rememberReceiptLogo,
  type DirectPrintSettings
} from '../../utils/thermalPrint';
import { receiptLogoImage } from '../../utils/image';
import { receiptFor, receiptHtml } from '../pdv/printReceipt';
import { SectorPrintForm } from './SectorPrintForm';
import { saveStoredValue } from '../pdv/storage';
import { COMANDA_EXEMPLOS } from './comandaExemplos';
import { PrinterCalibration } from './PrinterCalibration';

type PrinterSettings = Required<
  Pick<
    DirectPrintSettings,
    | 'model'
    | 'characters'
    | 'deviceName'
    | 'directPrint'
    | 'autoPrintStation'
    | 'connection'
    | 'port'
    | 'cut'
    | 'drawer'
    | 'extraLines'
    | 'largeText'
  >
> &
  Pick<DirectPrintSettings, 'paperConfirmed' | 'rasterMode' | 'cutCommand' | 'paperDetected' | 'paperAutoFixedAt'>;

const DEFAULT_SETTINGS: PrinterSettings = {
  model: 'Bematech MP-4200 TH',
  characters: 48,
  deviceName: '',
  directPrint: false,
  autoPrintStation: false,
  connection: 'windows',
  port: '',
  cut: 'full',
  drawer: 'disabled',
  extraLines: 0,
  largeText: false
};

const PRINTERS = ['Bematech MP-4200 TH', 'Epson TM-T20X', 'Elgin i9', 'Daruma DR800', 'Outra térmica ESC/POS'];
const SOURCE_OPTIONS: [OrderSource, string][] = [
  ['whatsapp', 'WhatsApp'],
  ['site', 'Cardápio digital'],
  ['ifood', 'iFood'],
  ['pdv', 'PDV']
];

function loadSettings(businessId: string): PrinterSettings {
  try {
    const saved = window.localStorage.getItem(printerSettingsKey(businessId));
    const parsed = saved ? (JSON.parse(saved) as Partial<PrinterSettings>) : {};
    const merged = { ...DEFAULT_SETTINGS, ...parsed };
    // Sem escolha salva, o computador com a impressora configurada imprime as automáticas (como no AutoPrintStation).
    if (parsed.autoPrintStation === undefined)
      merged.autoPrintStation = Boolean(merged.connection === 'port' && merged.port);
    // Largura nunca escolhida: a mesma que a comanda usa (deduzida pelo nome da impressora).
    if (parsed.characters === undefined)
      return { ...merged, characters: receiptWidthDots({ ...parsed, characters: undefined }) === 384 ? 32 : 48 };
    // Configuração antiga de 42 colunas: bobina de 80 mm.
    return { ...merged, characters: merged.characters === 32 ? 32 : 48 };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

type Check = NonNullable<
  Awaited<ReturnType<NonNullable<NonNullable<Window['deliverydqDesktop']>['verificarImpressora']>>>
>;
type CheckState =
  | { step: 'idle' }
  | { step: 'checking' }
  | { step: 'done'; tone: 'ok' | 'warn' | 'error'; title: string; text: string; installPort?: string }
  | { step: 'installing' }
  | { step: 'calibrating'; where: string };

/** Prévia: a comanda de verdade (o mesmo HTML que vai para a impressora), numa moldura sem scripts. */
function ReceiptFrame({ html, widthDots }: { html: string; widthDots: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);
  const scale = 300 / 576;
  return (
    <div className="receipt-paper" style={{ width: widthDots * scale, height: height * scale }}>
      <iframe
        ref={frame}
        title="Prévia da comanda"
        sandbox="allow-same-origin"
        srcDoc={html}
        style={{ width: widthDots, height, transform: `scale(${scale})` }}
        onLoad={() => {
          const document = frame.current?.contentDocument;
          if (document) setHeight(Math.ceil(document.documentElement.scrollHeight));
        }}
      />
    </div>
  );
}

export function PrinterPanel({
  businessId,
  businessName
}: {
  businessId: string;
  businessName: string;
  phone?: string;
}) {
  const [settings, setSettings] = useState<PrinterSettings>(() => loadSettings(businessId));
  const [example, setExample] = useState(COMANDA_EXEMPLOS[0].id);
  const [logo, setLogo] = useState('');
  const [logoFeedback, setLogoFeedback] = useState('');
  const [storeLogo, setStoreLogo] = useState('');
  const [numbering, setNumbering] = useState<'continuous' | 'daily'>('continuous');
  const [numberingFeedback, setNumberingFeedback] = useState('');
  const [printFeedback, setPrintFeedback] = useState('');
  const [check, setCheck] = useState<CheckState>({ step: 'idle' });
  const [networkAddress, setNetworkAddress] = useState('');
  const [found, setFound] = useState<Check | null>(null);
  const desktop = canPrintDirectly();
  const portPrinting = canPrintToPort();
  const [autoPrint, setAutoPrint] = useState<PrintSettingsView | null>(null);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [autoFeedback, setAutoFeedback] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const widthDots = settings.characters === 32 ? 384 : 576;

  // Cada mudança vale na hora (sem botão de salvar para esquecer).
  const apply = (next: PrinterSettings) => {
    setSettings(next);
    saveStoredValue(printerSettingsKey(businessId), next);
  };
  const update = <Key extends keyof PrinterSettings>(key: Key, value: PrinterSettings[Key]) =>
    apply({ ...settings, [key]: value });

  // Vindo do aviso do PDV ("Confirmar a bobina"): já imprime a folha de teste e faz as perguntas.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('testar') !== '1') return;
    const where =
      settings.connection === 'port' && settings.port
        ? settings.port.replace(/^printer:/, '').replace(/^tcp:/, 'rede ')
        : settings.connection === 'windows' && settings.deviceName
          ? settings.deviceName
          : '';
    if (where) setCheck({ step: 'calibrating', where });
    // Só na abertura da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadJobs = () =>
    api
      .printJobs()
      .then(setJobs)
      .catch(() => undefined);
  useEffect(() => {
    api
      .printSettings()
      .then((loaded) => {
        setAutoPrint(loaded);
        setLogo(loaded.logo ?? '');
      })
      .catch(() => undefined);
    api
      .storefrontAdmin()
      .then(({ settings: storefront }) => {
        setStoreLogo(storefront.appearance?.logo ?? '');
        setNumbering(storefront.ticketNumbering === 'daily' ? 'daily' : 'continuous');
      })
      .catch(() => undefined);
    void loadJobs();
  }, []);

  const scan = async () => {
    const result = await window.deliverydqDesktop?.verificarImpressora?.().catch(() => null);
    setFound(result ?? null);
    return result ?? null;
  };
  useEffect(() => {
    if (desktop) void scan();
  }, [desktop]);

  const saveAutoPrint = async (next: PrintSettingsView) => {
    setAutoPrint(next);
    setAutoFeedback('');
    try {
      setAutoPrint(await api.savePrintSettings({ enabled: next.enabled, sources: next.sources }));
      setAutoFeedback('Comanda automática salva.');
    } catch (reason) {
      setAutoFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    }
  };
  const saveNumbering = async (next: 'continuous' | 'daily') => {
    const before = numbering;
    setNumbering(next);
    setNumberingFeedback('');
    try {
      await api.saveStorefrontSettings({ ticketNumbering: next });
      setNumberingFeedback('Numeração salva: vale a partir do próximo pedido.');
    } catch (reason) {
      setNumbering(before);
      setNumberingFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    }
  };

  const saveLogo = async (next: string) => {
    setLogoFeedback('');
    try {
      const saved = await api.savePrintSettings({
        enabled: autoPrint?.enabled ?? false,
        sources: autoPrint?.sources ?? [],
        logo: next
      });
      setAutoPrint(saved);
      setLogo(saved.logo ?? '');
      rememberReceiptLogo(businessId, saved.logo ?? '');
      setLogoFeedback(next ? 'Logo salva: as próximas comandas já saem com ela.' : 'Logo retirada da comanda.');
    } catch (reason) {
      setLogoFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar a logo.');
    }
  };
  const pickLogo = async (source: File | string) => {
    try {
      await saveLogo(await receiptLogoImage(source));
    } catch (reason) {
      setLogoFeedback(reason instanceof Error ? reason.message : 'Não foi possível usar essa imagem.');
    }
  };

  const sample = COMANDA_EXEMPLOS.find((item) => item.id === example) ?? COMANDA_EXEMPLOS[0];
  const previewHtml = receiptHtml(sample.order, businessName, {
    widthDots,
    largeText: settings.largeText,
    logo,
    target: 'image'
  });

  const printSample = async (current: PrinterSettings = settings) => {
    const html = receiptFor(sample.order, businessName, current, { logo });
    // No navegador, o teste abre a janela de impressão; no app, sai direto.
    return printHtml(html, { ...current, directPrint: current.directPrint || desktop }, 'deliverydq-thermal-test');
  };
  const printTest = async () => {
    setPrintFeedback('Imprimindo…');
    const problem = await printSample();
    setPrintFeedback(problem ?? (desktop ? 'Teste enviado para a impressora.' : ''));
  };

  /** Procura a impressora, configura sozinho e imprime um teste. */
  const verify = async () => {
    setCheck({ step: 'checking' });
    const result = await scan();
    if (!result) {
      setCheck({
        step: 'done',
        tone: 'error',
        title: 'Não foi possível procurar',
        text: 'Abra o sistema pelo app Delivery das Quebradas para Windows, no computador ligado à impressora.'
      });
      return;
    }
    const usbPort = result.ports.find((port) => port.usb && port.brand) ?? result.ports.find((port) => port.usb);
    const thermalQueue = result.printers.find(
      (printer) => !NOT_THERMAL.test(printer.name) && LOOKS_THERMAL.test(printer.name)
    );
    const otherQueue = result.printers.find((printer) => !NOT_THERMAL.test(printer.name));
    const freeUsbPort = (result.usbPrinterPorts ?? []).find((port) => !port.used);
    let next: PrinterSettings | null = null;
    let where = '';
    if (usbPort && portPrinting) {
      next = {
        ...settings,
        connection: 'port',
        port: usbPort.port,
        model: MODEL_BY_BRAND[usbPort.brand] ?? (usbPort.brand ? 'Outra térmica ESC/POS' : settings.model),
        characters: guessPaper(usbPort.name, usbPort.brand)
      };
      where = `${usbPort.brand || 'Impressora térmica'} na ${usbPort.port} (direto, sem driver)`;
    } else if (thermalQueue && portPrinting) {
      next = {
        ...settings,
        connection: 'port',
        port: `printer:${thermalQueue.name}`,
        model: modelFromName(thermalQueue.name),
        characters:
          paperFromDriver(result, thermalQueue.name) ??
          guessPaper(thermalQueue.name, modelFromName(thermalQueue.name).split(' ')[0]),
        paperDetected: thermalQueue.paper ?? undefined
      };
      where = `${thermalQueue.displayName} (envio direto)`;
    } else if ((result.networkPrinters ?? []).length && portPrinting) {
      const rede = result.networkPrinters![0];
      next = { ...settings, connection: 'port', port: `tcp:${rede.host}:${rede.port}`, model: 'Outra térmica ESC/POS' };
      where = `Impressora na rede, em ${rede.host}`;
    } else if (freeUsbPort && window.deliverydqDesktop?.instalarImpressora) {
      setCheck({
        step: 'done',
        tone: 'warn',
        title: 'Achamos uma impressora USB sem driver',
        text: 'Podemos instalá-la agora com o driver que já vem no Windows (nada é baixado). O Windows vai pedir uma confirmação: clique em "Sim".',
        installPort: freeUsbPort.port
      });
      return;
    } else if (otherQueue) {
      next = {
        ...settings,
        connection: 'windows',
        deviceName: otherQueue.name,
        directPrint: true,
        characters:
          paperFromDriver(result, otherQueue.name) ??
          guessPaper(otherQueue.name, modelFromName(otherQueue.name).split(' ')[0]),
        paperDetected: otherQueue.paper ?? undefined
      };
      where = `${otherQueue.displayName} (impressora do Windows)`;
    }
    if (!next) {
      const usbOnly = result.usbWithoutPort[0];
      setCheck({
        step: 'done',
        tone: 'warn',
        title: usbOnly
          ? `Achamos ${usbOnly.brand || 'uma impressora USB'}, mas ela precisa de driver`
          : 'Nenhuma impressora encontrada',
        text: usbOnly
          ? 'O Windows reconheceu a impressora, mas não criou a porta de impressão. Instale o driver do fabricante (no site dele ou no CD que veio com ela) e clique em Verificar de novo.'
          : 'Confira se a impressora está na tomada, ligada no botão, com papel e com o cabo USB no computador. Depois clique em Verificar de novo.'
      });
      return;
    }
    await configureAndTest(next, where);
  };

  /** Instala a impressora USB com o driver genérico do Windows e já faz o teste. */
  const install = async (port: string) => {
    setCheck({ step: 'installing' });
    const result = await window.deliverydqDesktop
      ?.instalarImpressora?.(port)
      .catch(() => ({ ok: false, message: 'Não foi possível instalar.' }) as const);
    if (!result?.ok || !result.printer) {
      setCheck({
        step: 'done',
        tone: 'error',
        title: 'A impressora não foi instalada',
        text: result?.message || 'Não foi possível instalar.',
        installPort: port
      });
      return;
    }
    await scan();
    await configureAndTest(
      { ...settings, connection: 'port', port: `printer:${result.printer}`, model: 'Outra térmica ESC/POS' },
      `Impressora instalada na ${port}`
    );
  };

  const configureAndTest = async (next: PrinterSettings, where: string) => {
    // A impressora está neste computador: ele passa a imprimir as comandas automáticas.
    apply({ ...next, autoPrintStation: true });
    await saveAutoPrint({ enabled: true, sources: SOURCE_OPTIONS.map(([source]) => source) });
    // A folha de teste e as perguntas (texto, largura e corte) ficam com o assistente.
    setCheck({ step: 'calibrating', where });
  };
  const finishCalibration = (where: string, summary: string) =>
    setCheck({
      step: 'done',
      tone: 'ok',
      title: `Pronto! ${where}`,
      text: `${summary} A comanda automática está ligada: os pedidos do PDV, do cardápio digital, do WhatsApp e do iFood saem sozinhos neste computador quando entram em preparo.`
    });

  const thermalPrinters = (found?.printers ?? []).filter((printer) => !NOT_THERMAL.test(printer.name));

  const ports = found?.ports ?? [];
  const networkPrinters = found?.networkPrinters ?? [];
  // A mesma impressora instalada várias vezes no Windows (cada programa cria a sua fila): outro programa pode estar
  // imprimindo por outra fila, e a escolha da fila certa confunde. Só portas físicas (USB, COM, LPT, IP).
  const queueInUse =
    settings.connection === 'port' && settings.port.startsWith('printer:')
      ? settings.port.slice(8)
      : settings.connection === 'windows'
        ? settings.deviceName
        : '';
  const portOfQueue = (found?.printers ?? []).find((printer) => printer.name === queueInUse)?.portName ?? '';
  const sameDeviceQueues =
    portOfQueue && /^(USB\d|COM\d|LPT\d|IP_|\d{1,3}\.)/i.test(portOfQueue)
      ? (found?.printers ?? []).filter((printer) => printer.portName === portOfQueue)
      : [];
  const duplicateWarning =
    sameDeviceQueues.length > 1 ? (
      <p className="printer-duplicate" role="status">
        <b>
          Esta impressora está instalada {sameDeviceQueues.length} vezes no Windows ({portOfQueue}):{' '}
          {sameDeviceQueues.map((printer) => printer.displayName).join(', ')}.
        </b>{' '}
        Costuma ser um programa diferente em cada uma (iFood, 99 Food…). Se sair folha com letras estranhas, confira se
        ela não vem de outro programa. Para deixar uma só, apague as outras em Configurações do Windows › Impressoras e
        scanners, depois de conferir que nenhum outro programa usa.
      </p>
    ) : null;

  return (
    <section className="printer-panel">
      <header className="printer-header">
        <div>
          <p className="eyebrow">Operação</p>
          <h1>Impressora</h1>
          <span>Configure a impressora térmica das comandas.</span>
        </div>
        <div className="thermal-only-badge">
          <i /> Somente térmica
        </div>
      </header>

      <div className="printer-workspace">
        <form className="printer-settings" onSubmit={(event) => event.preventDefault()}>
          <div className={`printer-verify ${check.step === 'done' ? `is-${check.tone}` : ''}`}>
            <span className="printer-symbol" aria-hidden="true">
              <Icon name="printer" />
            </span>
            <div>
              <strong>Verificar impressora</strong>
              <small>
                Procura a impressora ligada neste computador, configura tudo sozinho e imprime uma comanda de teste.
              </small>
              {check.step === 'done' && (
                <p role="status">
                  <b>{check.title}</b>
                  {check.text}
                </p>
              )}
              {check.step === 'calibrating' && (
                <>
                  <p role="status">
                    <b>Encontramos: {check.where}</b>
                    Mandamos uma folha de teste. Responda para ajustarmos tudo sozinhos:
                  </p>
                  <PrinterCalibration
                    settings={settings}
                    apply={apply}
                    onFinish={(summary) => finishCalibration(check.where, summary)}
                  />
                </>
              )}
            </div>
            {check.step === 'done' && check.installPort ? (
              <button type="button" onClick={() => void install(check.installPort!)}>
                Instalar impressora
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void verify()}
                disabled={
                  check.step === 'checking' || check.step === 'installing' || check.step === 'calibrating' || !desktop
                }
              >
                {check.step === 'checking'
                  ? 'Procurando…'
                  : check.step === 'installing'
                    ? 'Instalando…'
                    : check.step === 'done'
                      ? 'Verificar de novo'
                      : 'Verificar'}
              </button>
            )}
            {!desktop && (
              <small className="printer-verify-hint">
                Disponível no app Delivery das Quebradas para Windows, instalado no computador da impressora.
              </small>
            )}
          </div>

          {desktop && (
            <fieldset className="printer-connection">
              <legend>Como a impressora está ligada</legend>
              {portPrinting && (
                <label className={`printer-option ${settings.connection === 'port' ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="conexao"
                    checked={settings.connection === 'port'}
                    onChange={() => update('connection', 'port')}
                  />
                  <span>
                    <strong>Envio direto para a térmica (recomendado)</strong>
                    <small>
                      A comanda sai como imagem: acentos, letras grandes e logo sempre certos, com corte. Funciona pelo
                      cabo USB sem driver, pela rede (Wi-Fi ou cabo) ou por uma impressora já instalada no Windows.
                    </small>
                  </span>
                </label>
              )}
              {settings.connection === 'port' && portPrinting && (
                <label>
                  <span>Porta da impressora</span>
                  <select value={settings.port} onChange={(event) => update('port', event.target.value)}>
                    <option value="">Escolha a porta</option>
                    {ports.map((port) => (
                      <option key={port.port} value={port.port}>
                        {port.port}
                        {port.brand ? ` · ${port.brand}` : port.usb ? ' · USB' : ''}
                      </option>
                    ))}
                    {thermalPrinters.map((printer) => (
                      <option key={printer.name} value={`printer:${printer.name}`}>
                        {printer.displayName} (Windows)
                      </option>
                    ))}
                    {networkPrinters.map((rede) => (
                      <option key={rede.host} value={`tcp:${rede.host}:${rede.port}`}>
                        Rede · {rede.host}
                      </option>
                    ))}
                    {settings.port &&
                      !ports.some((port) => port.port === settings.port) &&
                      !thermalPrinters.some((printer) => `printer:${printer.name}` === settings.port) &&
                      !networkPrinters.some((rede) => `tcp:${rede.host}:${rede.port}` === settings.port) && (
                        <option value={settings.port}>
                          {settings.port.replace(/^printer:/, '').replace(/^tcp:/, 'Rede · ')}
                          {settings.port.startsWith('tcp:') ? '' : ' (não encontrada agora)'}
                        </option>
                      )}
                  </select>
                </label>
              )}
              {settings.connection === 'port' && portPrinting && duplicateWarning}
              {settings.connection === 'port' && portPrinting && (
                <div className="printer-network">
                  <label>
                    <span>Impressora na rede (Wi-Fi ou cabo)</span>
                    <input
                      value={networkAddress}
                      onChange={(event) => setNetworkAddress(event.target.value)}
                      placeholder="Endereço IP, ex.: 192.168.0.50"
                      inputMode="decimal"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!/^\d{1,3}(\.\d{1,3}){3}(:\d{2,5})?$/.test(networkAddress.trim())}
                    onClick={() => {
                      const endereco = networkAddress.trim();
                      update('port', `tcp:${endereco.includes(':') ? endereco : `${endereco}:9100`}`);
                      setNetworkAddress('');
                    }}
                  >
                    Usar esta
                  </button>
                  <small>
                    O endereço sai na folha de autoteste da impressora (segure o botão de avançar papel ao ligar).
                  </small>
                </div>
              )}
              <label className={`printer-option ${settings.connection === 'windows' ? 'active' : ''}`}>
                <input
                  type="radio"
                  name="conexao"
                  checked={settings.connection === 'windows'}
                  onChange={() => update('connection', 'windows')}
                />
                <span>
                  <strong>Impressora instalada no Windows (com driver)</strong>
                  <small>Para impressoras de rede ou que já têm o driver do fabricante instalado.</small>
                </span>
              </label>
              {settings.connection === 'windows' && (
                <>
                  <label>
                    <span>Impressora do Windows</span>
                    <select value={settings.deviceName} onChange={(event) => update('deviceName', event.target.value)}>
                      <option value="">Impressora padrão do Windows</option>
                      {thermalPrinters.map((printer) => (
                        <option key={printer.name} value={printer.name}>
                          {printer.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  {duplicateWarning}
                  <label className="printer-check">
                    <input
                      type="checkbox"
                      checked={settings.directPrint}
                      onChange={(event) => update('directPrint', event.target.checked)}
                    />
                    <span>
                      <strong>Imprimir direto, sem abrir a janela de impressão</strong>
                      <small>A comanda sai na hora ao clicar em Imprimir no pedido.</small>
                    </span>
                  </label>
                </>
              )}
            </fieldset>
          )}

          <fieldset className="printer-logo">
            <legend>Logo na comanda</legend>
            <div>
              <span className="printer-logo-preview">
                {logo ? <img src={logo} alt="Logo da comanda" /> : 'Sem logo'}
              </span>
              <div className="printer-logo-actions">
                <button type="button" onClick={() => fileInput.current?.click()}>
                  {logo ? 'Trocar imagem' : 'Enviar imagem'}
                </button>
                {storeLogo && storeLogo !== logo && (
                  <button type="button" onClick={() => void pickLogo(storeLogo)}>
                    Usar a logo do cardápio digital
                  </button>
                )}
                {logo && (
                  <button type="button" onClick={() => void saveLogo('')}>
                    Tirar a logo
                  </button>
                )}
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void pickLogo(file);
                }}
              />
            </div>
            <small>
              {logoFeedback ||
                'Sai em preto e branco no topo de todas as comandas, em todos os computadores. Logo com fundo branco e traço forte fica melhor.'}
            </small>
          </fieldset>

          <fieldset className="printer-connection printer-numbering">
            <legend>Número da comanda</legend>
            <label className={`printer-option ${numbering === 'continuous' ? 'active' : ''}`}>
              <input
                type="radio"
                name="numeracao"
                checked={numbering === 'continuous'}
                onChange={() => void saveNumbering('continuous')}
              />
              <span>
                <strong>Contínuo</strong>
                <small>Cada pedido tem um número que nunca se repete (2001, 2002, 2003…).</small>
              </span>
            </label>
            <label className={`printer-option ${numbering === 'daily' ? 'active' : ''}`}>
              <input
                type="radio"
                name="numeracao"
                checked={numbering === 'daily'}
                onChange={() => void saveNumbering('daily')}
              />
              <span>
                <strong>Recomeça todo dia</strong>
                <small>
                  Começa do 1 quando o caixa abre e vai até o caixa fechar. No dia seguinte, volta para o 1. Sem caixa
                  aberto, recomeça à meia-noite. O número do sistema aparece pequeno na comanda.
                </small>
              </span>
            </label>
            {numberingFeedback && <small role="status">{numberingFeedback}</small>}
          </fieldset>

          <div className="printer-pair">
            <label>
              <span>Bobina</span>
              <select
                value={settings.characters}
                // Escolhida à mão: a largura fica confirmada (o PDV para de pedir o teste).
                onChange={(event) =>
                  apply({ ...settings, characters: Number(event.target.value) as 32 | 48, paperConfirmed: true })
                }
              >
                <option value={48}>80 mm (a mais comum)</option>
                <option value={32}>58 mm (estreita)</option>
              </select>
              {settings.paperDetected && (
                <small className={settings.paperDetected === (settings.characters === 32 ? 58 : 80) ? '' : 'is-warn'}>
                  {settings.paperDetected === (settings.characters === 32 ? 58 : 80)
                    ? `O driver da impressora confirma: bobina de ${settings.paperDetected} mm.`
                    : `O driver da impressora diz ${settings.paperDetected} mm. Se a comanda sai cortada ou estreita, use "Verificar impressora" e responda o teste para confirmar a largura (há térmicas de 58 mm instaladas com driver de 80).`}
                </small>
              )}
            </label>
            <label>
              <span>Tamanho da letra</span>
              <select
                value={settings.largeText ? 'large' : 'normal'}
                onChange={(event) => update('largeText', event.target.value === 'large')}
              >
                <option value="normal">Normal</option>
                <option value="large">Grande</option>
              </select>
            </label>
          </div>

          {autoPrint && (
            <fieldset className="printer-auto">
              <legend>Comanda automática</legend>
              <label className="printer-check">
                <input
                  type="checkbox"
                  checked={autoPrint.enabled}
                  onChange={(event) => void saveAutoPrint({ ...autoPrint, enabled: event.target.checked })}
                />
                <span>
                  <strong>Imprimir sozinho quando o pedido entrar em preparo</strong>
                  <small>Pedido em Pix automático só imprime depois de pago. Cada pedido sai uma vez só.</small>
                </span>
              </label>
              {autoPrint.enabled && (
                <div className="printer-auto-sources">
                  {SOURCE_OPTIONS.map(([source, label]) => (
                    <label key={source}>
                      <input
                        type="checkbox"
                        checked={autoPrint.sources.includes(source)}
                        onChange={(event) =>
                          void saveAutoPrint({
                            ...autoPrint,
                            sources: event.target.checked
                              ? [...autoPrint.sources, source]
                              : autoPrint.sources.filter((item) => item !== source)
                          })
                        }
                      />{' '}
                      {label}
                    </label>
                  ))}
                </div>
              )}
              {autoPrint.enabled && <SectorPrintForm />}
              {desktop ? (
                <label className="printer-check">
                  <input
                    type="checkbox"
                    checked={settings.autoPrintStation}
                    onChange={(event) => update('autoPrintStation', event.target.checked)}
                  />
                  <span>
                    <strong>Este computador imprime as comandas</strong>
                    <small>
                      O app precisa ficar aberto. Se ele fechar, as comandas esperam na fila e o sistema avisa.
                    </small>
                  </span>
                </label>
              ) : (
                <small>
                  A comanda automática sai pelo app Delivery das Quebradas para Windows, instalado no computador da
                  impressora. O navegador não imprime sem abrir a janela de impressão.
                </small>
              )}
              {autoFeedback && <small role="status">{autoFeedback}</small>}
              {/* A lista das comandas fica só na Fila de impressão (antes aparecia aqui e lá). */}
              {jobs.length > 0 && (
                <p className="printer-queue-link">
                  {(() => {
                    const failed = jobs.filter((job) => job.status === 'failed').length;
                    return failed
                      ? `${failed === 1 ? '1 comanda não imprimiu' : `${failed} comandas não imprimiram`}.`
                      : 'As comandas impressas e as que estão na fila ficam na Fila de impressão.';
                  })()}{' '}
                  <Link to="/dashboard?tela=fila-de-impressao">Abrir a fila de impressão</Link>
                </p>
              )}
            </fieldset>
          )}

          <details className="printer-advanced">
            <summary>
              Configurações avançadas <i aria-hidden="true" />
            </summary>
            <div className="printer-advanced-body">
              <label>
                <span>Modelo da impressora</span>
                <select value={settings.model} onChange={(event) => update('model', event.target.value)}>
                  {PRINTERS.map((printer) => (
                    <option key={printer}>{printer}</option>
                  ))}
                </select>
                <small>O "Verificar impressora" escolhe sozinho. Define o comando de corte do papel.</small>
              </label>
              <div className="printer-pair">
                <label>
                  <span>Corte do papel</span>
                  <select
                    value={settings.cut}
                    onChange={(event) => update('cut', event.target.value as PrinterSettings['cut'])}
                  >
                    <option value="full">Cortar no fim do pedido</option>
                    <option value="partial">Corte parcial (deixa presa)</option>
                    <option value="none">Sem corte</option>
                  </select>
                </label>
                <label>
                  <span>Espaço antes do corte</span>
                  <div className="printer-stepper">
                    <button type="button" onClick={() => update('extraLines', Math.max(0, settings.extraLines - 1))}>
                      −
                    </button>
                    <output>{settings.extraLines}</output>
                    <button type="button" onClick={() => update('extraLines', Math.min(10, settings.extraLines + 1))}>
                      +
                    </button>
                  </div>
                </label>
              </div>
              <fieldset>
                <legend>Gaveta de dinheiro</legend>
                <p>Abre a gaveta ligada na impressora a cada comanda (só na impressão direta no cabo USB).</p>
                <div className="printer-radios">
                  {(
                    [
                      ['disabled', 'Desligada'],
                      ['pin2', 'Pino 2'],
                      ['pin5', 'Pino 5']
                    ] as const
                  ).map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="drawer"
                        checked={settings.drawer === value}
                        onChange={() => update('drawer', value)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {settings.connection === 'port' && supportsCompatibilityMode() && (
                <label>
                  <span>Modo da imagem</span>
                  <select
                    value={settings.rasterMode === 'esc-star' ? 'esc-star' : 'gs-v-0'}
                    onChange={(event) => update('rasterMode', event.target.value as 'gs-v-0' | 'esc-star')}
                  >
                    <option value="gs-v-0">Padrão</option>
                    <option value="esc-star">Compatibilidade (térmicas mais simples)</option>
                  </select>
                  <small>
                    Se a comanda sai com símbolos ou letras estranhas, use Compatibilidade: é um pouco mais lento, mas
                    as térmicas mais simples entendem.
                  </small>
                </label>
              )}
              {settings.connection === 'windows' && (
                <p className="printer-driver-note">
                  Na impressora do Windows, o corte e a gaveta seguem as preferências do driver da impressora.
                </p>
              )}
            </div>
          </details>

          <div className="printer-actions">
            <button type="button" className="printer-test" onClick={() => void printTest()}>
              Imprimir teste
            </button>
          </div>
          <p className="printer-feedback" role="status">
            {printFeedback || 'As mudanças valem na hora para este computador.'}
          </p>
        </form>

        <aside className="receipt-preview">
          <header>
            <div>
              <strong>Prévia da comanda</strong>
              <span>Bobina {settings.characters === 32 ? '58' : '80'} mm · exatamente como sai na impressora</span>
            </div>
          </header>
          <div className="receipt-examples" role="group" aria-label="Exemplo de pagamento">
            {COMANDA_EXEMPLOS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === example ? 'active' : ''}
                onClick={() => setExample(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="receipt-stage">
            <ReceiptFrame html={previewHtml} widthDots={widthDots} />
          </div>
        </aside>
      </div>
    </section>
  );
}
