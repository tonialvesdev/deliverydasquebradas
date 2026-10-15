/**
 * Gera cardápio de exemplo para os negócios de demonstração.
 *
 * Uso:
 *   node launcher/gerar-cardapio.mjs
 *
 * Produtos com ticket coerente com o negócio e combos marcados na categoria,
 * que é o que a nota de oferta considera.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const cardapios = [
  {
    nome: 'Burger House',
    itens: [
      ['Combo Casa', 'Combo', 58.9, 21.5, 320],
      ['Combo Duplo', 'Combo', 72.9, 28.4, 180],
      ['Burger Clássico', 'Hambúrguer', 32.9, 12.1, 260],
      ['Burger Veggie', 'Hambúrguer', 34.9, 13.8, 90],
      ['Batata Rústica', 'Acompanhamento', 24.9, 7.2, 410],
      ['Milkshake', 'Bebida', 19.9, 6.4, 230]
    ]
  },
  {
    nome: 'Casa Nostra Pizzas',
    itens: [
      ['Combo Pizza + Refri', 'Combo', 89.9, 32.5, 210],
      ['Pizza Margherita', 'Pizza', 68.0, 22.0, 190],
      ['Pizza Calabresa', 'Pizza', 72.0, 24.5, 240],
      ['Pizza Quatro Queijos', 'Pizza', 82.0, 31.0, 150],
      ['Pizza Portuguesa', 'Pizza', 78.0, 27.8, 130],
      ['Borda Recheada', 'Acompanhamento', 14.0, 4.2, 300],
      ['Refrigerante 2L', 'Bebida', 14.9, 5.1, 280]
    ]
  },
  {
    nome: 'Açaí da Praça',
    itens: [
      ['Combo Açaí + Granola', 'Combo', 32.0, 9.8, 240],
      ['Açaí 300ml', 'Açaí', 19.0, 6.1, 180],
      ['Açaí 500ml', 'Açaí', 26.0, 8.3, 310],
      ['Açaí 700ml', 'Açaí', 34.0, 11.2, 120],
      ['Copo Trufado', 'Sobremesa', 29.9, 10.4, 95]
    ]
  },
  {
    // Conta de demonstração: cardápio próprio para a nota de oferta ser real.
    nome: 'Burger Demo',
    itens: [
      ['Combo Casa', 'Combo', 58.9, 21.5, 320],
      ['Combo Duplo', 'Combo', 72.9, 28.4, 180],
      ['Burger Clássico', 'Hambúrguer', 32.9, 12.1, 260],
      ['Burger Veggie', 'Hambúrguer', 34.9, 13.8, 90],
      ['Batata Rústica', 'Acompanhamento', 24.9, 7.2, 410],
      ['Milkshake', 'Bebida', 19.9, 6.4, 230]
    ]
  }
];

const empresas = JSON.parse(readFileSync(path.join(raiz, 'data', 'businesses.json'), 'utf8'));
const usados = new Set();
const produtos = [];
let contador = 0;

for (const cardapio of cardapios) {
  const empresa = empresas.find((item) => item.name === cardapio.nome && !usados.has(item.id));
  if (!empresa) {
    console.warn(`  aviso: negócio "${cardapio.nome}" não encontrado — pulando`);
    continue;
  }
  usados.add(empresa.id);
  for (const [nome, categoria, preco, custo, volume] of cardapio.itens) {
    contador += 1;
    produtos.push({
      id: `prod-${String(contador).padStart(3, '0')}`,
      businessId: empresa.id,
      name: nome,
      category: categoria,
      price: preco,
      cost: custo,
      active: true,
      salesVolume: volume,
      createdAt: new Date().toISOString()
    });
  }
}

const arquivo = path.join(raiz, 'data', 'products.json');
const idsGerados = new Set([...usados]);
const antigos = JSON.parse(readFileSync(arquivo, 'utf8')).filter((produto) => !idsGerados.has(produto.businessId));

writeFileSync(arquivo, `${JSON.stringify([...antigos, ...produtos])}\n`, 'utf8');

console.log(`produtos gerados: ${produtos.length}`);
for (const cardapio of cardapios) {
  const doNegocio = produtos.filter((produto) => cardapio.itens.some(([nome]) => nome === produto.name));
  const combos = doNegocio.filter((produto) => produto.category.toLowerCase().includes('combo')).length;
  console.log(`  ${cardapio.nome.padEnd(20)} ${String(doNegocio.length).padStart(2)} itens | ${combos} combos`);
}
