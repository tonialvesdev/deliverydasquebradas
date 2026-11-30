/**
 * Custo estimado de cada uso de IA, para o painel "Custo de IA" do administrador.
 * Preços em US$ por milhão de tokens (entrada, saída), conferidos em 27/11/2026. Os do Gemini e do DeepSeek
 * são aproximados: conferir no painel de cada empresa quando as chaves estiverem ligadas.
 * Guardado em micro-dólares (US$ 0,000001) para somar sem erro de arredondamento.
 */
const TEXT_PRICES: [RegExp, number, number][] = [
  [/haiku/i, 0.1, 0.5],
  [/sonnet/i, 2, 10],
  [/opus/i, 4, 20],
  [/gemini.*flash/i, 0.75, 3.5],
  [/deepseek/i, 1.2, 5],
  [/gpt/i, 2, 8]
];
/** Preço de quando o modelo não está na lista (o do Sonnet, para não subestimar). */
const DEFAULT_PRICE: [number, number] = [2, 10];

/** Uma imagem do GPT Image em qualidade média (cerca de US$ 0,02). */
export const IMAGE_COST_MICROS = 20_000;

/** Tokens × preço por milhão = micro-dólares. */
export function textCostMicros(model: string, inputTokens: number, outputTokens: number) {
  const [input, output] = TEXT_PRICES.find(([pattern]) => pattern.test(model))?.slice(1) ?? DEFAULT_PRICE;
  // Provedor que não devolve a contagem: conta 0 (um NaN estragaria a soma do mês no painel).
  const tokens = (value: number) => Math.max(0, Number(value) || 0);
  return Math.round(tokens(inputTokens) * (input as number) + tokens(outputTokens) * (output as number));
}

/** Cotação usada no painel (DOLAR_REAL no servidor; padrão R$ 5,50). */
export const usdToBrl = () => Number(process.env.DOLAR_REAL?.replace(',', '.')) || 5.5;
