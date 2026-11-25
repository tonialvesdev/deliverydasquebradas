import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import { printQueueAlerts, runPrintRound } from '../../services/printStation';
import type { PrintJob } from '../../types';
import { loadPrintSettings, printStationId } from '../../utils/thermalPrint';
import { printOrderReceipt } from '../pdv/printReceipt';
import { storefrontOrder } from '../pdv/orders';

/** Volta de segurança (o aviso ao vivo do servidor costuma chegar antes). */
const CHECK_INTERVAL_MS = 5_000;
const NO_PREP_TIMES = { counterMin: 0, counterMax: 0, deliveryMin: 0, deliveryMax: 0 };

/**
 * Fica ligado enquanto o painel está aberto. No computador marcado como "de impressão", imprime as comandas da fila.
 * Em qualquer computador, avisa a equipe quando uma comanda deu erro ou está parada.
 */
export function AutoPrintStation({ businessId, businessName }: { businessId: string; businessName: string }) {
  const feed = useLiveFeed();
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [retrying, setRetrying] = useState('');
  const [dismissed, setDismissed] = useState('');
  // Lugar do aviso no topo da tela do painel: aviso flutuante cobria botões (no celular, o de criar o pedido).
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // Procura de novo a cada volta da fila: a tela do painel pode ter sido montada de novo.
  useEffect(() => setSlot(document.getElementById('dashboard-alerts')), [jobs]);
  const running = useRef(false);
  const again = useRef(false);

  const check = useCallback(async () => {
    // Pedido novo chegou durante uma volta: em vez de esperar a próxima, faz outra logo em seguida.
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      const settings = loadPrintSettings(businessId);
      // Padrão: o computador com a impressora configurada imprime as automáticas (desmarcar vale).
      const station = settings.autoPrintStation ?? Boolean(settings.connection === 'port' && settings.port);
      if (station && window.maispedidoDesktop?.imprimir) {
        const stationId = printStationId(businessId);
        await runPrintRound({
          claim: () => api.claimPrintJob(stationId),
          print: ({ job, order }) =>
            printOrderReceipt(storefrontOrder(order, NO_PREP_TIMES), businessId, businessName, {
              // Sai direto, sem janela: ninguém está na frente do computador para confirmar.
              direct: true,
              reprint: job.reprint,
              sector: job.sectorName
            }),
          report: (jobId, problem) => api.reportPrintJob(jobId, stationId, problem).catch(() => undefined)
        });
      }
      setJobs(await api.printJobs());
    } catch {
      // Sem conexão ou sem permissão: a próxima volta tenta de novo.
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void check();
      }
    }
  }, [businessId, businessName]);

  // Pedido mudou (o servidor avisa na hora) ou passou o intervalo de segurança.
  useEffect(() => {
    void check();
  }, [check, feed.orders]);
  useEffect(() => {
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [check]);

  const { failed, stuck } = printQueueAlerts(jobs);
  // Fechado pela pessoa: só volta quando aparece outra comanda parada ou com erro.
  const alertKey = [...stuck, ...failed].map((job) => job.id).join(',');
  if ((!failed.length && !stuck.length) || alertKey === dismissed) return null;

  const retry = async (id: string) => {
    setRetrying(id);
    await api.retryPrintJob(id).catch(() => undefined);
    setRetrying('');
    void check();
  };

  const alert = (
    <div className={`print-alert${slot ? ' is-inline' : ''}`} role="alert">
      <button
        type="button"
        className="print-alert-close"
        aria-label="Fechar aviso"
        onClick={() => setDismissed(alertKey)}
      >
        ×
      </button>
      {stuck.length > 0 && (
        <p>
          {stuck.length === 1
            ? `A comanda #${stuck[0].orderNumber} está parada`
            : `${stuck.length} comandas estão paradas`}
          : confira se o app está aberto no computador de impressão.
        </p>
      )}
      {failed.slice(0, 3).map((job) => (
        <p key={job.id}>
          A comanda #{job.orderNumber} não imprimiu{job.error ? ` (${job.error})` : ''}. O pedido continua registrado.
          <button type="button" disabled={retrying === job.id} onClick={() => void retry(job.id)}>
            Imprimir de novo
          </button>
        </p>
      ))}
    </div>
  );
  return slot ? createPortal(alert, slot) : alert;
}
