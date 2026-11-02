/**
 * Gera pedidos de exemplo com padrões reais de operação:
 * fim de semana forte, terça fraca, pico no jantar e almoço no meio da semana.
 *
 * Uso:
 *   node launcher/gerar-pedidos.mjs             (30 dias para os negócios de exemplo)
 *   node launcher/gerar-pedidos.mjs --dias 60
 *
 * Os negócios são localizados pelo nome em data/businesses.json, então funciona
 * também para a conta de demonstração criada pelo servidor. Os dados são
 * determinísticos: rodar de novo produz o mesmo arquivo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argumentos = process.argv.slice(2);
const indiceDias = argumentos.indexOf('--dias');
const DIAS = indiceDias >= 0 ? Number(argumentos[indiceDias + 1]) || 30 : 30;

/** Gerador determinístico: mesma entrada, mesmo arquivo. */
function criarSorteio(semente) {
  let estado = semente >>> 0;
  return () => {
    estado = (estado * 1664525 + 1013904223) >>> 0;
    return estado / 4294967296;
  };
}

/** Distribui um valor inteiro entre pesos, sem perder pedidos. */
function distribuir(total, pesos) {
  const soma = pesos.reduce((a, b) => a + b, 0);
  if (soma <= 0) return pesos.map(() => 0);
  const bruto = pesos.map((peso) => (total * peso) / soma);
  const inteiros = bruto.map(Math.floor);
  const sobra = total - inteiros.reduce((a, b) => a + b, 0);
  const ordem = bruto
    .map((valor, indice) => ({ indice, resto: valor - Math.floor(valor) }))
    .sort((a, b) => b.resto - a.resto);
  for (let i = 0; i < sobra; i += 1) inteiros[ordem[i % ordem.length].indice] += 1;
  return inteiros;
}

/** Escolhe um item da lista respeitando os pesos. */
function escolherPorPeso(itens, sorteio) {
  const total = itens.reduce((soma, item) => soma + item[1], 0);
  let alvo = sorteio() * total;
  for (const item of itens) {
    alvo -= item[1];
    if (alvo <= 0) return item[0];
  }
  return itens[0][0];
}

const perfis = [
  {
    nome: 'Burger House',
    chave: 'burger',
    totalMes: 937,
    ticketBase: 48.5,
    canais: [
      ['iFood', 58],
      ['WhatsApp', 26],
      ['Instagram', 10],
      ['Site', 6]
    ],
    // domingo forte, terça fraca
    pesoDia: [1.25, 0.7, 0.66, 0.85, 0.98, 1.3, 1.4],
    // jantar concentrado
    pesoHora: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 1, 0.9, 0.5, 0.3, 0.4, 0.7, 1.4, 2.1, 2.4, 1.6, 0.8, 0.2],
    taxaRecompra: 0.42,
    mediaFiel: 3.6,
    itens: ['Combo Casa', 'Burger Clássico', 'Combo Duplo', 'Batata Rústica', 'Milkshake', 'Burger Veggie']
  },
  {
    nome: 'Casa Nostra Pizzas',
    chave: 'pizza',
    totalMes: 860,
    ticketBase: 72,
    canais: [
      ['WhatsApp', 61],
      ['Instagram', 22],
      ['Site', 17]
    ],
    pesoDia: [1.3, 0.6, 0.6, 0.8, 1.05, 1.35, 1.4],
    pesoHora: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.2, 0.4, 0.3, 0.2, 0.3, 0.5, 0.9, 1.8, 2.6, 2.4, 1.3, 0.5, 0.1],
    taxaRecompra: 0.5,
    mediaFiel: 3.8,
    itens: [
      'Pizza Margherita',
      'Pizza Calabresa',
      'Pizza Quatro Queijos',
      'Pizza Portuguesa',
      'Borda Recheada',
      'Refrigerante 2L'
    ]
  },
  {
    nome: 'Açaí da Praça',
    chave: 'acai',
    totalMes: 590,
    ticketBase: 27,
    canais: [
      ['iFood', 82],
      ['WhatsApp', 18]
    ],
    pesoDia: [1.15, 0.85, 0.8, 0.9, 1.0, 1.15, 1.2],
    pesoHora: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.9, 1.1, 1.5, 1.8, 1.7, 1.3, 0.9, 0.6, 0.4, 0.2, 0.1, 0],
    // Açaíteria: muita compra por impulso, pouca recompra.
    taxaRecompra: 0.24,
    mediaFiel: 3.2,
    itens: ['Açaí 500ml', 'Açaí 300ml', 'Açaí 700ml', 'Açaí com Granola', 'Copo Trufado']
  },
  {
    // Negócio da demonstração: dados próprios para a apresentação ter o que mostrar.
    nome: 'Burger Demo',
    chave: 'demo',
    totalMes: 937,
    ticketBase: 48.5,
    canais: [
      ['iFood', 52],
      ['WhatsApp', 28],
      ['Instagram', 12],
      ['Site', 8]
    ],
    pesoDia: [1.3, 0.68, 0.64, 0.86, 1.0, 1.28, 1.38],
    pesoHora: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.6, 1, 0.9, 0.5, 0.3, 0.4, 0.7, 1.4, 2.1, 2.4, 1.6, 0.8, 0.2],
    taxaRecompra: 0.38,
    mediaFiel: 3.4,
    itens: ['Combo Casa', 'Burger Clássico', 'Combo Duplo', 'Batata Rústica', 'Milkshake', 'Burger Veggie']
  }
];

const empresas = JSON.parse(readFileSync(path.join(raiz, 'data', 'businesses.json'), 'utf8'));
const usados = new Set();

for (const perfil of perfis) {
  const empresa = empresas.find((item) => item.name === perfil.nome && !usados.has(item.id));
  if (!empresa) {
    console.warn(`  aviso: negócio "${perfil.nome}" não encontrado em data/businesses.json — pulando`);
    continue;
  }
  usados.add(empresa.id);
  perfil.businessId = empresa.id;
}

const alvos = perfis.filter((perfil) => perfil.businessId);
if (alvos.length === 0) {
  console.error('Nenhum negócio de exemplo encontrado. Rode o servidor uma vez para criar a conta de demonstração.');
  process.exit(1);
}

const hoje = new Date();
hoje.setHours(23, 59, 59, 0);

const pedidos = [];
const clientes = [];
let contadorPedido = 0;

for (const perfil of alvos) {
  const sorteio = criarSorteio(perfil.chave.length * 7919 + perfil.totalMes);
  const total = Math.round((perfil.totalMes / 30) * DIAS);

  // Quantos dias têm movimento e com que peso.
  const contagemPorDia = new Map();
  for (let offset = DIAS - 1; offset >= 0; offset -= 1) {
    const data = new Date(hoje.getTime() - offset * 24 * 60 * 60 * 1000);
    contagemPorDia.set(data, perfil.pesoDia[data.getDay()]);
  }
  const dias = [...contagemPorDia.keys()];
  const quantidades = distribuir(total, [...contagemPorDia.values()]);

  // Monta o saco de fichas (uma ficha = uma compra) resolvendo o sistema:
  // quantos clientes de 1×, 2× e 3× compras cabem no volume do período, já
  // respeitando a taxa de recompra desejada. Sem essa conta, o volume empurra
  // quase todos os clientes para 2+ compras e a recompra sai irreal (>80%).
  const saco = [];
  const contagem = new Map();
  const adicionar = (id) => {
    saco.push(id);
    contagem.set(id, (contagem.get(id) ?? 0) + 1);
  };

  const taxaAlvo = perfil.taxaRecompra;
  // Proporção entre quem volta 2× e quem volta 3× dentro do grupo recorrente.
  const fatia3 = 0.2;
  const mediaRecorrente = 2 + fatia3; // 2,2 compras por cliente que volta
  const mediaUmaCompra = 1;
  const mediaGeral = taxaAlvo * mediaRecorrente + (1 - taxaAlvo) * mediaUmaCompra;
  const quantosClientes = Math.max(1, Math.round(total / mediaGeral));
  const recorrentes = Math.round(quantosClientes * taxaAlvo);
  const com3 = Math.round(recorrentes * fatia3);
  const com2 = Math.max(0, recorrentes - com3);
  const com1 = Math.max(0, quantosClientes - recorrentes);

  let indiceCliente = 0;
  const criar = (quantas) => {
    indiceCliente += 1;
    const id = `cust-${perfil.chave}-${String(indiceCliente).padStart(3, '0')}`;
    for (let n = 0; n < quantas; n += 1) adicionar(id);
  };

  for (let i = 0; i < com3; i += 1) criar(3);
  for (let i = 0; i < com2; i += 1) criar(2);
  for (let i = 0; i < com1; i += 1) criar(1);

  // Acerta a diferença de arredondamento sem criar cliente novo.
  let ajuste = total - saco.length;
  let guarda = 0;
  while (ajuste !== 0 && guarda < 5000) {
    guarda += 1;
    const passo = ajuste > 0 ? 1 : -1;
    const candidato = [...contagem.entries()].find(([, quantidade]) =>
      passo > 0 ? quantidade >= 2 && quantidade < 4 : quantidade === 1 || quantidade === 2
    )?.[0];
    if (!candidato) break;
    if (passo > 0) {
      adicionar(candidato);
    } else {
      const indice = saco.indexOf(candidato);
      saco.splice(indice, 1);
      const restante = contagem.get(candidato) - 1;
      if (restante <= 0) contagem.delete(candidato);
      else contagem.set(candidato, restante);
    }
    ajuste -= passo;
  }

  // Embaralha para as compras ficarem espalhadas no tempo.
  for (let i = saco.length - 1; i > 0; i -= 1) {
    const j = Math.floor(sorteio() * (i + 1));
    [saco[i], saco[j]] = [saco[j], saco[i]];
  }

  const resumoPorCliente = new Map();
  const ultimoPedidoDoCliente = new Map();
  let ficha = 0;

  dias.forEach((data, indiceDia) => {
    const quantidade = quantidades[indiceDia];
    if (quantidade <= 0) return;
    const porHora = distribuir(quantidade, perfil.pesoHora);

    porHora.forEach((quantidadeHora, hora) => {
      for (let i = 0; i < quantidadeHora; i += 1) {
        const canal = escolherPorPeso(perfil.canais, sorteio);
        // Variação de ticket: a maioria perto da base, com alguns pedidos maiores.
        const variacao = 1 + (sorteio() - 0.45) * 0.45;
        const ticket = Math.max(12, Math.round(perfil.ticketBase * variacao * 100) / 100);

        // O saco tem exatamente uma ficha por pedido: consumir em ordem (sem
        // reciclar) é o que garante a quantidade certa de compras por cliente.
        const clienteId = saco[ficha];
        ficha += 1;
        if (!clienteId) continue;

        const acumulado = resumoPorCliente.get(clienteId) ?? { pedidos: 0, total: 0 };
        acumulado.pedidos += 1;
        acumulado.total += ticket;
        resumoPorCliente.set(clienteId, acumulado);

        const quando = new Date(data);
        quando.setHours(hora, Math.floor(sorteio() * 60), 0, 0);

        contadorPedido += 1;
        pedidos.push({
          id: `order-${String(contadorPedido).padStart(5, '0')}`,
          businessId: perfil.businessId,
          customerId: clienteId,
          total: ticket,
          items: [perfil.itens[Math.floor(sorteio() * perfil.itens.length)]],
          channel: canal,
          status: 'delivered',
          createdAt: quando.toISOString()
        });
        ultimoPedidoDoCliente.set(clienteId, quando.toISOString());
      }
    });
  });

  for (const [clienteId, resumo] of resumoPorCliente) {
    clientes.push({
      id: clienteId,
      businessId: perfil.businessId,
      name: `Cliente ${clienteId.slice(-3).toUpperCase()}`,
      phone: `119${String(10000000 + resumo.pedidos * 37).slice(0, 8)}`,
      totalOrders: resumo.pedidos,
      totalSpent: Math.round(resumo.total * 100) / 100,
      averageTicket: Math.round((resumo.total / resumo.pedidos) * 100) / 100,
      lastOrderAt: ultimoPedidoDoCliente.get(clienteId) ?? hoje.toISOString(),
      createdAt: new Date(hoje.getTime() - 180 * 24 * 60 * 60 * 1000).toISOString()
    });
  }
}

pedidos.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

const arquivoPedidos = path.join(raiz, 'data', 'orders.json');
const arquivoClientes = path.join(raiz, 'data', 'customers.json');

// Preserva registros de negócios fora dos perfis de exemplo.
const idsGerados = new Set(alvos.map((perfil) => perfil.businessId));
const pedidosAntigos = JSON.parse(readFileSync(arquivoPedidos, 'utf8')).filter(
  (pedido) => !idsGerados.has(pedido.businessId)
);
const clientesAntigos = JSON.parse(readFileSync(arquivoClientes, 'utf8')).filter(
  (cliente) => !idsGerados.has(cliente.businessId)
);

writeFileSync(arquivoPedidos, `${JSON.stringify([...pedidosAntigos, ...pedidos])}\n`, 'utf8');
writeFileSync(arquivoClientes, `${JSON.stringify([...clientesAntigos, ...clientes])}\n`, 'utf8');

const nomes = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
console.log(`pedidos gerados: ${pedidos.length} (${DIAS} dias) | clientes: ${clientes.length}`);
for (const perfil of alvos) {
  const doNegocio = pedidos.filter((pedido) => pedido.businessId === perfil.businessId);
  const receita = doNegocio.reduce((soma, pedido) => soma + pedido.total, 0);
  const porDia = new Map();
  const porCliente = new Map();
  for (const pedido of doNegocio) {
    const dia = new Date(pedido.createdAt).getDay();
    porDia.set(dia, (porDia.get(dia) ?? 0) + 1);
    porCliente.set(pedido.customerId, (porCliente.get(pedido.customerId) ?? 0) + 1);
  }
  const recorrentes = [...porCliente.values()].filter((quantidade) => quantidade >= 2).length;
  const taxa = Math.round((recorrentes / porCliente.size) * 100);
  const melhor = [...porDia.entries()].sort((a, b) => b[1] - a[1])[0];
  const pior = [...porDia.entries()].sort((a, b) => a[1] - b[1])[0];
  console.log(
    `  ${perfil.nome.padEnd(20)} ${String(doNegocio.length).padStart(4)} pedidos | ticket ${(receita / doNegocio.length).toFixed(2)} | recompra ${String(taxa).padStart(2)}% | forte: ${nomes[melhor[0]]} (${melhor[1]}) | fraco: ${nomes[pior[0]]} (${pior[1]})`
  );
}
