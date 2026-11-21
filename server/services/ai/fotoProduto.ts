/**
 * Pedido de foto de produto para a IA de imagem (Lia): foto de comida profissional, sem texto, marca nem
 * pessoas, no formato quadrado do cardápio. O pedido vai em inglês (as IAs de imagem seguem melhor) e o
 * nome do prato em português, como o cliente vê.
 */
export function productPhotoPrompt(input: { name: string; description?: string; category?: string }) {
  const clean = (value = '') =>
    value
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const name = clean(input.name);
  const description = clean(input.description);
  const category = clean(input.category);
  return [
    `Professional food photography for a Brazilian delivery menu: "${name}"`,
    category ? `(menu category: ${category})` : '',
    description ? `Dish details: ${description}.` : '',
    'Show only the food as it is served to the customer, appetizing and realistic, filling most of the frame,',
    'natural soft light, 45-degree angle, shallow depth of field, clean neutral background.',
    'No text, no letters, no logos, no brands, no watermark, no people, no hands. Square composition.'
  ]
    .filter(Boolean)
    .join(' ');
}
