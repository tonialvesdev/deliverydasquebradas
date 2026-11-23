import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { api } from '../../services/api/client';
import { loadPrintSettings } from '../../utils/thermalPrint';
import { FIRST_STEPS, progressOf, type FirstStep, type FirstStepId } from '../../utils/primeirosPassos';

type Props = {
  businessId: string;
  /** Link público do cardápio (para o pedido de teste e a divulgação). */
  storefrontUrl: string;
  /** Abre a tela do sistema (/dashboard?tela=<slug>). */
  onOpen: (slug: string) => void;
};

/** O que fica só neste navegador: guia oculto, passos marcados à mão (divulgar, pular a impressora). */
type LocalState = { hidden?: boolean; marked?: Partial<Record<FirstStepId, boolean>> };
const keyOf = (businessId: string) => `maispedido:primeiros-passos:${businessId}`;
function readLocal(businessId: string): LocalState {
  try {
    return JSON.parse(window.localStorage.getItem(keyOf(businessId)) || '{}') as LocalState;
  } catch {
    return {};
  }
}
function writeLocal(businessId: string, state: LocalState) {
  try {
    window.localStorage.setItem(keyOf(businessId), JSON.stringify(state));
  } catch {
    // sem armazenamento: vale só nesta tela
  }
}

/** Impressora pronta neste computador: escolhida na tela Impressora (porta, rede ou fila do Windows). */
function printerReady(businessId: string) {
  const settings = loadPrintSettings(businessId);
  return Boolean((settings.connection === 'port' && settings.port) || settings.deviceName);
}

/**
 * Primeiros passos no Início: guia de configuração para contas novas. Cada passo explica o que fazer e abre a
 * tela certa; o que já está feito aparece marcado. Some quando tudo fica pronto ou quando a pessoa oculta.
 */
export function FirstSteps({ businessId, storefrontUrl, onOpen }: Props) {
  const [server, setServer] = useState<Partial<Record<FirstStepId, boolean>> | null>(null);
  const [local, setLocal] = useState<LocalState>(() => readLocal(businessId));
  const [open, setOpen] = useState<FirstStepId | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    void api
      .firstSteps()
      .then((result) => setServer(result.done))
      .catch(() => setServer((current) => current ?? {}));
  }, []);
  // Confere de novo ao voltar para a aba (a pessoa configurou algo em outra tela ou no celular).
  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const save = (next: LocalState) => {
    setLocal(next);
    writeLocal(businessId, next);
  };
  const mark = (id: FirstStepId) => save({ ...local, marked: { ...local.marked, [id]: true } });

  if (!server) return null;
  const done: Partial<Record<FirstStepId, boolean>> = {
    ...server,
    printer: printerReady(businessId),
    ...Object.fromEntries(Object.entries(local.marked ?? {}).filter(([, value]) => value))
  };
  const { count, total, complete } = progressOf(done);
  const current = open ?? FIRST_STEPS.find((step) => !done[step.id])?.id ?? null;

  // Tudo pronto e já ocultado, ou ocultado no meio: só um botão discreto para reabrir.
  if (local.hidden)
    return complete ? null : (
      <button type="button" className="first-steps-reopen" onClick={() => save({ ...local, hidden: false })}>
        <Icon name="list" />
        Primeiros passos: {count} de {total} feitos
      </button>
    );

  const act = async (step: FirstStep) => {
    if (step.slug) return onOpen(step.slug);
    if (step.id === 'test-order') {
      if (storefrontUrl) window.open(storefrontUrl, '_blank', 'noopener');
      return;
    }
    if (step.id === 'share' && storefrontUrl) {
      try {
        await navigator.clipboard.writeText(storefrontUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        window.prompt('Copie o link do seu cardápio:', storefrontUrl);
      }
      mark('share');
    }
  };

  return (
    <section className="first-steps" aria-label="Primeiros passos">
      <header className="first-steps-head">
        <div>
          <h2>{complete ? 'Tudo pronto para vender!' : 'Primeiros passos'}</h2>
          <p>
            {complete
              ? 'A loja está configurada. Bons pedidos!'
              : 'Configure a loja nesta ordem. Cada passo abre a tela certa e fica marcado quando estiver feito.'}
          </p>
        </div>
        <div className="first-steps-progress">
          <span>
            {count} de {total}
          </span>
          <span className="first-steps-bar" aria-hidden="true">
            <i style={{ width: `${(count / total) * 100}%` }} />
          </span>
          <button type="button" className="first-steps-hide" onClick={() => save({ ...local, hidden: true })}>
            {complete ? 'Fechar' : 'Ocultar'}
          </button>
        </div>
      </header>

      {!complete && (
        <ol className="first-steps-list">
          {FIRST_STEPS.map((step, index) => {
            const isDone = Boolean(done[step.id]);
            const isOpen = current === step.id;
            return (
              <li key={step.id} className={`first-step${isDone ? ' is-done' : ''}${isOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="first-step-row"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : step.id)}
                >
                  <span className="first-step-mark" aria-hidden="true">
                    {isDone ? <Icon name="check" /> : index + 1}
                  </span>
                  <span className="first-step-title">
                    {step.title}
                    {step.optional && !isDone && <small>opcional</small>}
                  </span>
                  <span className="first-step-state">{isDone ? 'Feito' : ''}</span>
                  <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} />
                </button>
                {isOpen && (
                  <div className="first-step-body">
                    <p>{step.why}</p>
                    <ol>
                      {step.how.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ol>
                    <div className="first-step-actions">
                      <button
                        type="button"
                        className="button"
                        disabled={!step.slug && !storefrontUrl}
                        onClick={() => void act(step)}
                      >
                        {step.id === 'share' && copied ? 'Link copiado!' : step.action}
                      </button>
                      {!isDone && (step.optional || step.id === 'share') && (
                        <button type="button" className="button secondary" onClick={() => mark(step.id)}>
                          {step.optional ? 'Pular este passo' : 'Já fiz'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
