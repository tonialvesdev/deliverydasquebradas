import { useEffect, useRef, useState } from 'react';
import {
  CUT_COMMANDS,
  cutCommand,
  printHtml,
  supportsCompatibilityMode,
  type DirectPrintSettings
} from '../../utils/thermalPrint';

/**
 * Folha de teste da impressora: título, acentos, uma régua de ponta a ponta (com "FIM" na direita, para saber se
 * a bobina é mais estreita) e o corte. Desenhada como as comandas (imagem), na largura configurada.
 */
export function calibrationHtml(widthDots: number, attempt: string) {
  const ticks = Array.from({ length: 12 }, (_, index) => `<i class="${index % 2 ? 'w' : 'b'}">${index + 1}</i>`).join(
    ''
  );
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Teste da impressora</title><style>
*{box-sizing:border-box;margin:0;padding:0}html,body{background:#fff;color:#000}body{width:${widthDots}px;padding:4px 0 10px;font:22px/1.3 Arial,Helvetica,sans-serif}
.c{text-align:center}.t{font-size:34px;font-weight:700}.band{margin:8px 0;padding:4px;background:#000;color:#fff;text-align:center;font-weight:700;font-size:26px}
.acc{font-size:30px;font-weight:700;text-align:center;margin:6px 0}.ruler{display:flex;height:44px;border:3px solid #000}.ruler i{flex:1;display:grid;place-items:center;font-style:normal;font-weight:700;font-size:18px}
.ruler .b{background:#000;color:#fff}.ends{display:flex;justify-content:space-between;font-size:30px;font-weight:900;margin-top:4px}.small{font-size:18px;text-align:center;margin-top:8px}
</style></head><body>
<div class="c t">TESTE DA IMPRESSORA</div>
<div class="c">Delivery das Quebradas</div>
<div class="band">ACENTOS</div>
<div class="acc">AÇÃO · coração · pão · Ônibus · água</div>
<div class="band">RÉGUA</div>
<div class="ruler">${ticks}</div>
<div class="ends"><span>◀ INÍCIO</span><span>FIM ▶</span></div>
<div class="small">${attempt}</div>
</body></html>`;
}

type Step = 'legible' | 'mode-help' | 'nothing' | 'width' | 'wide' | 'cut' | 'sequence' | 'sequence-help' | 'done';

/** Folhas do teste em sequência: o defeito das térmicas simples aparecia na segunda folha, nunca na primeira. */
const SEQUENCE_SHEETS = 3;

/**
 * Assistente do "Verificar impressora": imprime a folha de teste e, pelas respostas, ajusta sozinho a largura da
 * bobina e o comando de corte, ou explica como pôr a impressora no modo padrão (ESC/POS).
 */
export function PrinterCalibration<S extends DirectPrintSettings>({
  settings,
  apply,
  onFinish
}: {
  settings: S;
  apply: (next: S) => void;
  onFinish: (summary: string) => void;
}) {
  const [current, setCurrent] = useState<S>(settings);
  const [step, setStep] = useState<Step>('legible');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  /** Já tentou a bobina de 80 mm e ela saiu cortada: não pergunta de novo se sobrou espaço. */
  const [wideFailed, setWideFailed] = useState(false);
  /** Resumo das etapas já respondidas, mostrado quando as folhas seguidas também saem certas. */
  const [summary, setSummary] = useState('');
  const [sequencePrinted, setSequencePrinted] = useState(false);
  const started = useRef(false);
  const direct = current.connection === 'port' && Boolean(current.port);
  const widthDots = current.characters === 32 ? 384 : 576;

  const print = async (next: S, attempt: string) => {
    setBusy(true);
    const problem = await printHtml(
      calibrationHtml(next.characters === 32 ? 384 : 576, attempt),
      { ...next, directPrint: true },
      'deliverydq-teste-impressora'
    );
    setBusy(false);
    if (problem) setNote(`O teste não saiu: ${problem}`);
    return !problem;
  };
  const save = (next: S) => {
    setCurrent(next);
    apply(next);
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void print(current, 'Folha de teste');
    // Só na abertura do assistente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nextCut = async () => {
    const tried = cutCommand(current);
    const index = CUT_COMMANDS.indexOf(tried as (typeof CUT_COMMANDS)[number]);
    const following = CUT_COMMANDS[index + 1];
    if (!following) {
      const next = {
        ...current,
        cut: 'none' as const,
        cutCommand: undefined,
        extraLines: Math.max(3, current.extraLines ?? 0)
      };
      save(next);
      finish(
        'Nenhum comando cortou: a impressora parece não ter a lâmina de corte. A comanda sai com um espaço no fim para destacar na serrilha.'
      );
      return;
    }
    const next = { ...current, cut: 'full' as const, cutCommand: following };
    save(next);
    setNote(`Tentando outro jeito de cortar (${index + 2} de ${CUT_COMMANDS.length}).`);
    await print(next, `Corte: tentativa ${index + 2} de ${CUT_COMMANDS.length}`);
  };

  /** Largura respondida: fica confirmada (o PDV para de pedir o teste). */
  const afterWidth = () => {
    save({ ...current, paperConfirmed: true });
    if (direct) setStep('cut');
    else finish('Impressora configurada. O corte do papel segue as preferências do driver no Windows.');
  };

  /** Texto, largura e corte certos: falta conferir várias folhas seguidas, como numa hora de movimento. */
  const finish = (text: string) => {
    setSummary(text);
    setSequencePrinted(false);
    setNote('');
    setStep('sequence');
  };
  const done = (text: string) => {
    setStep('done');
    onFinish(text);
  };
  const printSequence = async (next: S) => {
    setSequencePrinted(false);
    for (let sheet = 1; sheet <= SEQUENCE_SHEETS; sheet++)
      if (!(await print(next, `Folha ${sheet} de ${SEQUENCE_SHEETS} em sequência`))) return;
    setSequencePrinted(true);
  };

  const answer = (label: string, onClick: () => void, primary = false) => (
    <button type="button" className={primary ? 'is-primary' : ''} disabled={busy} onClick={onClick}>
      {label}
    </button>
  );

  if (step === 'done') return null;
  return (
    <div className="printer-calibration" role="group" aria-label="Teste da impressora">
      {busy && <p className="printer-calibration-busy">Imprimindo a folha de teste…</p>}
      {step === 'legible' && (
        <>
          <strong>1. Saiu a folha "TESTE DA IMPRESSORA" com o texto legível?</strong>
          <div>
            {answer('Sim, saiu certa', () => setStep('width'), true)}
            {answer('Saiu em branco ou com símbolos', () => {
              // Imagem mais larga que a bobina de 58 mm: muitas térmicas imprimem símbolos ("ÿÿÿ") em vez dela.
              // Antes de falar em modo da marca, tenta a largura estreita, que sai em qualquer térmica.
              if (widthDots === 576) {
                const next = { ...current, characters: 32 };
                save(next);
                setWideFailed(true);
                setNote('Isso costuma ser a bobina de 58 mm. Imprimimos de novo na largura estreita.');
                void print(next, 'Bobina de 58 mm');
                return;
              }
              // Ainda com símbolos na estreita: algumas térmicas simples só entendem o modo de compatibilidade.
              if (direct && current.rasterMode !== 'esc-star' && supportsCompatibilityMode()) {
                const next = { ...current, rasterMode: 'esc-star' as const };
                save(next);
                setNote('Tentamos o modo de compatibilidade, que as térmicas mais simples entendem.');
                void print(next, 'Modo de compatibilidade');
                return;
              }
              setStep('mode-help');
            })}
            {answer('Não saiu nada', () => setStep('nothing'))}
          </div>
        </>
      )}
      {step === 'mode-help' && (
        <>
          <strong>A impressora parece estar num modo próprio da marca</strong>
          <small>
            O Delivery das Quebradas usa o padrão das térmicas (ESC/POS). Algumas Bematech, Daruma e Star vêm de fábrica
            em outro modo. Para conferir e trocar:
          </small>
          <ol>
            <li>Desligue a impressora.</li>
            <li>Segure o botão de avançar papel e ligue: sai a página de autoteste, com o modo atual.</li>
            <li>
              Procure "ESC/POS" ou "Emulação". Se estiver em outro modo (ESC/Bema, Star Line…), troque para ESC/POS pelo
              programa de configuração do fabricante (no site da marca) ou como o manual indicar.
            </li>
            <li>Ligue de novo e clique em "Imprimir de novo".</li>
          </ol>
          <div>
            {answer(
              'Imprimir de novo',
              () => void print(current, 'Folha de teste').then(() => setStep('legible')),
              true
            )}
          </div>
        </>
      )}
      {step === 'nothing' && (
        <>
          <strong>Nada saiu</strong>
          <small>
            Confira se a impressora está ligada, com a tampa fechada, com papel (o lado térmico virado para fora) e com
            o cabo no computador.
          </small>
          <div>
            {answer(
              'Imprimir de novo',
              () => void print(current, 'Folha de teste').then(() => setStep('legible')),
              true
            )}
          </div>
        </>
      )}
      {step === 'width' && (
        <>
          <strong>2. A régua saiu inteira, com "FIM ▶" na ponta direita?</strong>
          <div>
            {answer(
              'Sim, inteira',
              () => {
                setNote('');
                // Na largura estreita, confere se a bobina não é a de 80 mm (sobraria uma faixa em branco).
                if (widthDots === 384 && !wideFailed) return setStep('wide');
                afterWidth();
              },
              true
            )}
            {answer('Não, ficou cortada', () => {
              if (widthDots === 576) setWideFailed(true);
              if (widthDots === 384) {
                setNote('Já está na bobina de 58 mm, a mais estreita. Seguimos assim.');
                afterWidth();
                return;
              }
              const next = { ...current, characters: 32 };
              save(next);
              setNote('Trocamos para a bobina de 58 mm e imprimimos de novo.');
              void print(next, 'Bobina de 58 mm');
            })}
          </div>
        </>
      )}
      {step === 'wide' && (
        <>
          <strong>A régua ocupou a largura toda do papel?</strong>
          <small>Se sobrou uma faixa em branco à direita, a sua bobina é a larga (80 mm).</small>
          <div>
            {answer('Sim, ocupou tudo', () => afterWidth(), true)}
            {answer('Não, sobrou espaço à direita', () => {
              const next = { ...current, characters: 48 };
              save(next);
              setStep('width');
              setNote('Trocamos para a bobina de 80 mm e imprimimos de novo.');
              void print(next, 'Bobina de 80 mm');
            })}
          </div>
        </>
      )}
      {step === 'cut' && (
        <>
          <strong>3. O papel foi cortado no fim da folha?</strong>
          <div>
            {answer(
              'Sim, cortou',
              () => {
                save({
                  ...current,
                  cut: 'full',
                  cutCommand: cutCommand(current) === 'none' ? undefined : cutCommand(current)
                });
                finish('Impressora testada: texto, largura e corte certos.');
              },
              true
            )}
            {answer('Não cortou', () => void nextCut())}
            {answer('Minha impressora não corta', () => {
              save({
                ...current,
                cut: 'none',
                cutCommand: undefined,
                extraLines: Math.max(3, current.extraLines ?? 0)
              });
              finish('Sem corte: a comanda sai com um espaço no fim para destacar na serrilha.');
            })}
          </div>
        </>
      )}
      {step === 'sequence' && (
        <>
          <strong>4. Agora {SEQUENCE_SHEETS} folhas seguidas, como numa hora de movimento</strong>
          <small>
            Algumas térmicas simples imprimem a primeira folha certa e as seguintes com letras estranhas. Este teste
            pega isso antes do primeiro pedido.
          </small>
          {!sequencePrinted ? (
            <div>
              {answer(`Imprimir ${SEQUENCE_SHEETS} folhas`, () => void printSequence(current), true)}
              {answer('Pular este teste', () => done(summary))}
            </div>
          ) : (
            <>
              <strong>As {SEQUENCE_SHEETS} folhas saíram certas?</strong>
              <div>
                {answer('Sim, todas certas', () => done(`${summary} Folhas seguidas conferidas.`), true)}
                {answer('Alguma saiu com letras estranhas', () => {
                  // As térmicas que se perdem no comando de imagem padrão costumam entender o modo de compatibilidade.
                  if (direct && current.rasterMode !== 'esc-star' && supportsCompatibilityMode()) {
                    const next = { ...current, rasterMode: 'esc-star' as const };
                    save(next);
                    setNote('Trocamos para o modo de compatibilidade e imprimimos de novo.');
                    void printSequence(next);
                    return;
                  }
                  setStep('sequence-help');
                })}
              </div>
            </>
          )}
        </>
      )}
      {step === 'sequence-help' && (
        <>
          <strong>Ainda sai folha com letras estranhas</strong>
          <ol>
            {!direct && (
              <li>
                Em "Como a impressora está ligada", escolha "Envio direto para a térmica" e faça o teste de novo: é o
                jeito que mais funciona nas térmicas simples.
              </li>
            )}
            <li>
              Se outro programa (iFood, 99 Food, Anota AI…) também imprime nesta impressora, confira se a folha estranha
              não é a dele. Nesses programas, use a impressão gráfica.
            </li>
            <li>Ligue o cabo USB direto no computador, sem extensão ou hub, e desligue e ligue a impressora.</li>
            <li>Se continuar, fale com o suporte do Delivery das Quebradas.</li>
          </ol>
          <div>
            {answer(
              'Testar de novo',
              () => {
                setSequencePrinted(false);
                setStep('sequence');
              },
              true
            )}
            {answer('Terminar assim', () => done(summary))}
          </div>
        </>
      )}
      {note && <small className="printer-calibration-note">{note}</small>}
    </div>
  );
}
