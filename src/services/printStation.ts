import type { PrintJob, StorefrontOrder } from '../types';

export type ClaimedPrint = { job: PrintJob; order: StorefrontOrder };

type Station = {
  claim: () => Promise<ClaimedPrint | null>;
  /** Imprime e devolve o problema, ou null se a impressora aceitou. */
  print: (claimed: ClaimedPrint) => Promise<string | null>;
  report: (jobId: string, problem: string | null) => Promise<unknown>;
};

/** Maior número de comandas numa volta: a seguinte continua de onde parou. */
const MAX_PER_ROUND = 20;

/** Uma volta do computador de impressão: pega, imprime e devolve o resultado até a fila esvaziar. */
export async function runPrintRound({ claim, print, report }: Station) {
  let printed = 0;
  for (let round = 0; round < MAX_PER_ROUND; round++) {
    const claimed = await claim();
    if (!claimed) break;
    const problem = await print(claimed).catch((error: unknown) =>
      error instanceof Error ? error.message : 'Não foi possível imprimir.'
    );
    // Sem conseguir avisar o servidor, a reserva vence e a comanda volta marcada como possível repetição.
    await report(claimed.job.id, problem);
    if (!problem) printed++;
  }
  return printed;
}

/** O que a equipe precisa saber da fila: erros e comandas paradas porque nenhum computador está imprimindo. */
export function printQueueAlerts(jobs: PrintJob[], now = Date.now()) {
  return {
    failed: jobs.filter((job) => job.status === 'failed'),
    stuck: jobs.filter(
      (job) => (job.status === 'pending' || job.status === 'printing') && now - Date.parse(job.createdAt) > 2 * 60_000
    )
  };
}
