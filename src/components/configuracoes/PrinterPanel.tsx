import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../Icon';
import { api, type PrintSettingsView } from '../../services/api/client';
import type { OrderSource, PrintJob } from '../../types';
import { canPrintDirectly, printHtml, printerSettingsKey } from '../../utils/thermalPrint';
import { saveStoredValue } from '../pdv/storage';

type PrinterSettings = {
  model: string;
  characters: 32 | 42 | 48;
  drawer: 'disabled' | 'pin2' | 'pin5';
  accents: boolean;
  cp860: boolean;
  extraLines: number;
  cut: 'partial' | 'full' | 'none';
  advancedFormatting: boolean;
  titleStyle: 'standard' | 'highlighted' | 'double';
  fontHeight: 'standard' | 'double';
  bold: boolean;
  /** Impressora do Windows onde a comanda sai (app desktop). Vazio = impressora padrão. */
  deviceName: string;
  /** Imprimir direto, sem abrir a janela de impressão (app desktop). */
  directPrint: boolean;
  /** Este computador imprime as comandas automáticas (app desktop). */
  autoPrintStation: boolean;
};

const DEFAULT_SETTINGS: PrinterSettings = {
  model: 'Bematech MP-4200 TH',
  characters: 32,
  drawer: 'disabled',
  accents: true,
  cp860: true,
  extraLines: 0,
  cut: 'partial',
  advancedFormatting: true,
  titleStyle: 'highlighted',
  fontHeight: 'standard',
  bold: true,
  deviceName: '',
  directPrint: false,
  autoPrintStation: false
};

const PRINTERS = ['Bematech MP-4200 TH', 'Epson TM-T20X', 'Elgin i9', 'Daruma DR800', 'Outra térmica ESC/POS'];
const storageKey = printerSettingsKey;
const SOURCE_OPTIONS: [OrderSource, string][] = [
  ['whatsapp', 'WhatsApp'],
  ['site', 'Cardápio digital'],
  ['ifood', 'iFood'],
  ['pdv', 'PDV']
];
const JOB_STATUS: Record<PrintJob['status'], string> = {
  pending: 'Na fila',
  printing: 'Imprimindo',
  sent: 'Enviada à impressora',
  failed: 'Com erro',
  skipped: 'Não impressa (pedido cancelado ou já impresso)'
};

function loadSettings(businessId: string): PrinterSettings {
  try {
    const saved = window.localStorage.getItem(storageKey(businessId));
    return saved ? { ...DEFAULT_SETTINGS, ...(JSON.parse(saved) as Partial<PrinterSettings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function PrinterPanel({
  businessId,
  businessName,
  phone
}: {
  businessId: string;
  businessName: string;
  phone?: string;
}) {
  const [settings, setSettings] = useState<PrinterSettings>(() => loadSettings(businessId));
  const [saved, setSaved] = useState(false);
  const paperWidth = settings.characters === 32 ? '58 mm' : '80 mm';
  const thermalText = (text: string) =>
    settings.accents ? text : text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const rule = useMemo(() => '-'.repeat(settings.characters), [settings.characters]);

  const update = <Key extends keyof PrinterSettings>(key: Key, value: PrinterSettings[Key]) => {
    setSaved(false);
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const save = () => {
    saveStoredValue(storageKey(businessId), settings);
    setSaved(true);
  };

  const [printers, setPrinters] = useState<{ name: string; displayName: string }[] | null>(null);
  const [printFeedback, setPrintFeedback] = useState('');
  const desktop = canPrintDirectly();
  const [autoPrint, setAutoPrint] = useState<PrintSettingsView | null>(null);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [autoFeedback, setAutoFeedback] = useState('');

  const loadJobs = () =>
    api
      .printJobs()
      .then(setJobs)
      .catch(() => undefined);
  useEffect(() => {
    api
      .printSettings()
      .then(setAutoPrint)
      .catch(() => undefined);
    void loadJobs();
  }, []);

  const saveAutoPrint = async (next: PrintSettingsView) => {
    setAutoPrint(next);
    setAutoFeedback('');
    try {
      setAutoPrint(await api.savePrintSettings(next));
      setAutoFeedback('Comanda automática salva.');
    } catch (reason) {
      setAutoFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    }
  };
  const reprint = async (id: string) => {
    await api.retryPrintJob(id).catch(() => undefined);
    await loadJobs();
  };

  useEffect(() => {
    if (!desktop) return;
    window.maispedidoDesktop
      ?.listarImpressoras?.()
      .then(setPrinters)
      .catch(() => setPrinters([]));
  }, [desktop]);

  const printTest = async () => {
    const receipt = document.querySelector('.thermal-receipt')?.outerHTML;
    if (!receipt) return;
    const width = settings.characters === 32 ? '58mm' : '80mm';
    setPrintFeedback('');
    const problem = await printHtml(
      `<!doctype html><html><head><meta charset="utf-8"><title>Teste térmico</title><style>@page{size:${width} auto;margin:3mm}*{box-sizing:border-box}body{margin:0;width:${width};background:#fff;color:#000;font:11px/1.18 "Courier New",monospace}.thermal-receipt{width:100%;padding:0}.receipt-center{text-align:center}.receipt-title{font-size:16px;font-weight:800}.receipt-rule{overflow:hidden;white-space:nowrap}.receipt-section{margin:8px 0}.receipt-section h3{margin:0 0 5px;font-size:13px}.receipt-row{display:flex;justify-content:space-between;gap:8px}.receipt-row span:last-child{text-align:right;white-space:nowrap}.receipt-total{font-weight:800}.receipt-note{text-align:center;font-weight:800}.thermal-receipt.is-double .receipt-title{font-size:20px}.thermal-receipt.is-tall{line-height:1.45}</style></head><body>${receipt}</body></html>`,
      settings,
      'maispedido-thermal-test'
    );
    setPrintFeedback(problem ?? (settings.directPrint && desktop ? 'Teste enviado direto para a impressora.' : ''));
  };

  return (
    <section className="printer-panel">
      <header className="printer-header">
        <div>
          <p className="eyebrow">Operação</p>
          <h1>Impressora</h1>
          <span>Configure a saída das comandas em impressoras térmicas.</span>
        </div>
        <div className="thermal-only-badge">
          <i /> Somente térmica
        </div>
      </header>

      <div className="printer-workspace">
        <form
          className="printer-settings"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <div className="printer-intro">
            <span className="printer-symbol" aria-hidden="true">
              <Icon name="printer" />
            </span>
            <div>
              <strong>Impressora da operação</strong>
              <small>O cupom será preparado no padrão ESC/POS para bobinas térmicas.</small>
            </div>
          </div>

          <label>
            <span>Impressora *</span>
            <select value={settings.model} onChange={(event) => update('model', event.target.value)}>
              {PRINTERS.map((printer) => (
                <option key={printer}>{printer}</option>
              ))}
            </select>
            <small>Selecione apenas um equipamento térmico conectado ao computador.</small>
          </label>
          {desktop && (
            <>
              <label>
                <span>Impressora do computador</span>
                <select value={settings.deviceName} onChange={(event) => update('deviceName', event.target.value)}>
                  <option value="">Impressora padrão do Windows</option>
                  {(printers ?? []).map((printer) => (
                    <option key={printer.name} value={printer.name}>
                      {printer.displayName}
                    </option>
                  ))}
                </select>
                <small>
                  {printers === null
                    ? 'Procurando impressoras…'
                    : printers.length
                      ? 'Onde as comandas são impressas.'
                      : 'Nenhuma impressora encontrada. Instale o driver da térmica no Windows.'}
                </small>
              </label>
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
                      O app precisa ficar aberto. Salve as configurações para valer. Se ele fechar, as comandas esperam
                      na fila e o sistema avisa.
                    </small>
                  </span>
                </label>
              ) : (
                <small>
                  A comanda automática sai pelo app MaisPedidos para Windows, instalado no computador da impressora. O
                  navegador não imprime sem abrir a janela de impressão.
                </small>
              )}
              {autoFeedback && <small role="status">{autoFeedback}</small>}
              {jobs.length > 0 && (
                <ul className="printer-auto-jobs">
                  {jobs.slice(0, 8).map((job) => (
                    <li key={job.id}>
                      <span>
                        #{job.orderNumber} · {JOB_STATUS[job.status]}
                        {job.error ? ` (${job.error})` : ''}
                      </span>
                      {(job.status === 'failed' || job.status === 'sent') && (
                        <button type="button" onClick={() => void reprint(job.id)}>
                          {job.status === 'failed' ? 'Tentar de novo' : 'Reimprimir'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          )}
          <label>
            <span>Largura da impressão</span>
            <select
              value={settings.characters}
              onChange={(event) => update('characters', Number(event.target.value) as PrinterSettings['characters'])}
            >
              <option value={32}>32 caracteres · bobina 58 mm</option>
              <option value={42}>42 caracteres · bobina 80 mm</option>
              <option value={48}>48 caracteres · bobina 80 mm ampla</option>
            </select>
            <small>A prévia respeita a largura útil escolhida.</small>
          </label>

          <details className="printer-advanced" open>
            <summary>
              Configurações avançadas <i aria-hidden="true" />
            </summary>
            <div className="printer-advanced-body">
              <p className="printer-driver-note">
                A comanda é impressa pelo driver da impressora no Windows. Gaveta, corte do papel e codificação são
                aplicados pelo driver: confira essas opções também nas preferências da impressora no Windows.
              </p>
              <fieldset>
                <legend>Gaveta de dinheiro</legend>
                <p>Abra a gaveta automaticamente ao imprimir uma comanda.</p>
                <div className="printer-radios">
                  {(
                    [
                      ['disabled', 'Desabilitada'],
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
              <label className="printer-check">
                <input
                  type="checkbox"
                  checked={settings.accents}
                  onChange={(event) => update('accents', event.target.checked)}
                />
                <span>
                  <strong>Habilitar acentos</strong>
                  <small>Desabilite caso o equipamento não reconheça caracteres acentuados.</small>
                </span>
              </label>
              <label className="printer-check">
                <input
                  type="checkbox"
                  checked={settings.cp860}
                  onChange={(event) => update('cp860', event.target.checked)}
                />
                <span>
                  <strong>Codificação CP860</strong>
                  <small>Compatibilidade de caracteres em português no padrão ESC/POS.</small>
                </span>
              </label>
              <div className="printer-pair">
                <label>
                  <span>Linhas extras</span>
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
                <label>
                  <span>Comando de corte</span>
                  <select
                    value={settings.cut}
                    onChange={(event) => update('cut', event.target.value as PrinterSettings['cut'])}
                  >
                    <option value="partial">Corte parcial</option>
                    <option value="full">Corte total</option>
                    <option value="none">Sem corte</option>
                  </select>
                </label>
              </div>
              <label className="printer-check">
                <input
                  type="checkbox"
                  checked={settings.advancedFormatting}
                  onChange={(event) => update('advancedFormatting', event.target.checked)}
                />
                <span>
                  <strong>Habilitar formatação avançada</strong>
                  <small>Use negrito e tamanhos ESC/POS compatíveis com a impressora.</small>
                </span>
              </label>
              {settings.advancedFormatting && (
                <div className="printer-formatting">
                  <label>
                    <span>Destaque dos títulos</span>
                    <select
                      value={settings.titleStyle}
                      onChange={(event) => update('titleStyle', event.target.value as PrinterSettings['titleStyle'])}
                    >
                      <option value="standard">Padrão</option>
                      <option value="highlighted">Destacado</option>
                      <option value="double">Tamanho duplo</option>
                    </select>
                  </label>
                  <label>
                    <span>Altura da fonte</span>
                    <select
                      value={settings.fontHeight}
                      onChange={(event) => update('fontHeight', event.target.value as PrinterSettings['fontHeight'])}
                    >
                      <option value="standard">Padrão</option>
                      <option value="double">Expandida</option>
                    </select>
                  </label>
                  <label className="printer-check">
                    <input
                      type="checkbox"
                      checked={settings.bold}
                      onChange={(event) => update('bold', event.target.checked)}
                    />
                    <span>
                      <strong>Habilitar negrito</strong>
                    </span>
                  </label>
                </div>
              )}
            </div>
          </details>

          <div className="printer-actions">
            <button type="button" className="printer-test" onClick={() => void printTest()}>
              Imprimir teste térmico
            </button>
            <button type="submit" className="printer-save">
              Salvar configurações
            </button>
          </div>
          <p className={`printer-feedback ${saved ? 'is-saved' : ''}`} role="status">
            {printFeedback ||
              (saved ? 'Configurações da impressora salvas.' : `Saída configurada para bobina de ${paperWidth}.`)}
          </p>
        </form>

        <aside className="receipt-preview">
          <header>
            <div>
              <strong>Prévia da impressão</strong>
              <span>
                {paperWidth} · {settings.characters} caracteres
              </span>
            </div>
            <small>Visualização aproximada</small>
          </header>
          <div className="receipt-stage">
            <article
              className={`thermal-receipt chars-${settings.characters} ${settings.titleStyle === 'double' ? 'is-double' : ''} ${settings.fontHeight === 'double' ? 'is-tall' : ''} ${settings.bold ? 'is-bold' : ''}`}
            >
              <div className="receipt-rule">{rule}</div>
              <div className="receipt-center">CONSUMO NO LOCAL</div>
              <div className="receipt-rule">{rule}</div>
              <div className="receipt-center">
                27/10/2026 11:48
                <br />
                {thermalText(businessName)}
              </div>
              <div className="receipt-rule">{rule}</div>
              <div className="receipt-title receipt-center">Pedido 2193</div>
              <div className="receipt-rule">{rule}</div>
              <section className="receipt-section">
                <h3>Itens</h3>
                <div>(1) Água</div>
                <div className="receipt-row">
                  <span>- Água mineral 500ml</span>
                  <span>R$ 7,90</span>
                </div>
                <br />
                <div>(1) Smash Burger</div>
                <div className="receipt-row">
                  <span>- Molho mostarda e mel</span>
                  <span>R$ 23,00</span>
                </div>
                <br />
                <div className="receipt-row">
                  <span>(1) Batata frita crocante</span>
                  <span>R$ 9,90</span>
                </div>
              </section>
              <div className="receipt-rule">{rule}</div>
              <section className="receipt-section">
                <h3>Observação do pedido</h3>
                <div>Retirar cebola e enviar guardanapos.</div>
              </section>
              <div className="receipt-rule">{rule}</div>
              <section className="receipt-section">
                <h3>Cliente</h3>
                <div>Nome: Cliente Teste</div>
                <div>Telefone: {phone || '(00) 00000-0000'}</div>
                <div>Quantidade de pedidos: 06</div>
              </section>
              <div className="receipt-rule">{rule}</div>
              <section className="receipt-section">
                <h3>Pagamento</h3>
                <div>Forma de pagamento: Dinheiro</div>
              </section>
              <div className="receipt-rule">{rule}</div>
              <p className="receipt-note">* Cobrar do cliente *</p>
              <div className="receipt-rule">{rule}</div>
              <div className="receipt-row">
                <span>Subtotal:</span>
                <span>R$ 40,80</span>
              </div>
              <div className="receipt-row receipt-total">
                <span>Total:</span>
                <span>R$ 40,80</span>
              </div>
              <br />
              <div className="receipt-row">
                <span>Troco para:</span>
                <span>Não precisa</span>
              </div>
              {Array.from({ length: settings.extraLines }, (_, index) => (
                <br key={index} />
              ))}
            </article>
          </div>
        </aside>
      </div>
    </section>
  );
}
