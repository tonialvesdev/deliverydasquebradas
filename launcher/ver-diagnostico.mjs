/** Mostra o diagnóstico calculado para cada negócio de exemplo, sem precisar do servidor. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.MAISPEDIDO_DATA_DIR = path.join(raiz, 'data');

// No Windows o import dinâmico precisa de URL, não de caminho absoluto.
const { runDiagnostic } = await import(
  pathToFileURL(path.join(raiz, 'server', 'services', 'diagnosticService.ts')).href
);
const { readCollection } = await import(pathToFileURL(path.join(raiz, 'server', 'database', 'jsonRepository.ts')).href);

const alvo = process.argv[2];
const negocios = await readCollection('businesses');
const escolhidos = alvo ? negocios.filter((b) => b.name.toLowerCase().includes(alvo.toLowerCase())) : negocios;

for (const negocio of escolhidos) {
  const d = await runDiagnostic(negocio);
  console.log('='.repeat(78));
  console.log(`${negocio.name}  |  score ${d.score}  |  gargalo: ${d.mainProblem}`);
  console.log('-'.repeat(78));

  if (d.orders) {
    const o = d.orders;
    console.log(
      `PEDIDOS  ${o.totalOrders} pedidos em ${o.days} dias | ticket ${o.averageTicket} | receita ${o.revenue.toFixed(0)} | ${o.ordersPerDay}/dia`
    );
    console.log(`  por dia: ${o.weekdays.map((w) => `${w.short} ${w.share}%`).join('  ')}`);
    console.log(
      `  forte: ${o.busiest.label} (${o.busiest.share}%)   fraco: ${o.quietest.label} (${o.quietest.share}%)`
    );
    console.log(`  pico: ${o.peakHour} (${o.peakHourShare}%)   almoço: ${o.lunchShare}%   jantar: ${o.dinnerShare}%`);
    console.log(`  canais: ${o.channels.map((c) => `${c.channel} ${c.share}%`).join('  ')}`);
    console.log(
      `  recompra: ${o.returningRate}% (${o.returningCustomers}/${o.totalCustomers})   baixo volume: ${o.lowVolume}`
    );
  } else {
    console.log('PEDIDOS  sem pedidos suficientes');
  }

  console.log(`AVISOS (${d.issues.length})`);
  if (d.issues.length === 0) console.log('  nenhum — os números fecham entre si');
  for (const problema of d.issues) {
    console.log(`  [${problema.severity}]${problema.field ? ` (${problema.field})` : ''} ${problema.message}`);
    if (problema.suggestion) console.log(`        → ${problema.suggestion}`);
  }

  console.log('RECOMENDAÇÕES');
  for (const r of d.recommendations) console.log(`  · ${r.title}\n    ${r.description}`);
  console.log('');
}
