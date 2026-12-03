/**
 * Prepara a foto do documento no próprio celular: gira conforme a câmera, reduz para no máximo 1600 px e salva como
 * JPEG. Desenhar de novo num canvas também descarta os metadados (como a localização), e o envio fica leve no 4G.
 */
const LADO_MAXIMO = 1600;

export async function fotoParaEnvio(arquivo: File): Promise<string> {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha uma foto.');
  const imagem = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }).catch(() => null);
  if (!imagem) throw new Error('Não foi possível abrir a foto. Tente tirar de novo.');
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagem.width, imagem.height));
  const largura = Math.round(imagem.width * escala);
  const altura = Math.round(imagem.height * escala);
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const contexto = canvas.getContext('2d');
  if (!contexto) throw new Error('Não foi possível preparar a foto.');
  contexto.drawImage(imagem, 0, 0, largura, altura);
  imagem.close();
  if (Math.max(largura, altura) < 480)
    throw new Error('A foto ficou pequena demais para conferir. Tire mais de perto.');
  return canvas.toDataURL('image/jpeg', 0.82);
}
