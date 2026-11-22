/**
 * Prepara uma foto escolhida pelo usuário para gravar no sistema: recorta o
 * centro num quadrado e reduz para `size` px em JPEG. Uma foto de celular de
 * vários MB vira algo em torno de 50–150 KB, que cabe no banco e carrega rápido.
 */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function squareImage(
  file: File,
  { size, maxBytes = 10 * 1024 * 1024, quality = 0.84 }: { size: number; maxBytes?: number; quality?: number }
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      reject(new Error('Escolha uma imagem JPG, PNG ou WebP.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`A foto deve ter no máximo ${Math.round(maxBytes / 1024 / 1024)} MB.`));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      image.onload = () => {
        const crop = Math.min(image.naturalWidth, image.naturalHeight);
        const sourceX = (image.naturalWidth - crop) / 2;
        const sourceY = (image.naturalHeight - crop) / 2;
        // Foto menor que o tamanho pedido não é ampliada (ficaria borrada).
        const output = Math.min(size, crop);
        const canvas = document.createElement('canvas');
        canvas.width = output;
        canvas.height = output;
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Não foi possível preparar essa imagem.'));
        // Fundo branco: PNG com transparência viraria preto no JPEG.
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, output, output);
        context.drawImage(image, sourceX, sourceY, crop, crop, 0, 0, output, output);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Reduz uma foto grande mantendo a proporção (sem recortar) e devolve um JPEG em data URL.
 * Usada para enviar a foto de um cardápio impresso à IA: o texto precisa continuar legível,
 * então o lado maior fica em até `maxSide` px, mas uma foto de celular de 8 MB cai para menos de 1 MB.
 */
export function fitImage(
  file: File,
  { maxSide = 2000, quality = 0.85 }: { maxSide?: number; quality?: number } = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Não foi possível abrir "${file.name}".`));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error(`Não foi possível abrir "${file.name}". Use uma foto JPG, PNG ou WebP.`));
      image.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Não foi possível preparar essa imagem.'));
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Capa do cardápio digital: recorta o centro na proporção 12:5 (larga, como uma faixa) e reduz para até
 * 1200 px de largura em JPEG. Uma foto de celular vira algo em torno de 100–250 KB.
 */
export function coverImage(file: File, { width = 1200, quality = 0.8 }: { width?: number; quality?: number } = {}) {
  return new Promise<string>((resolve, reject) => {
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return reject(new Error('Escolha uma imagem JPG, PNG ou WebP.'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('A foto deve ter no máximo 15 MB.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      image.onload = () => {
        const ratio = 12 / 5;
        let cropWidth = image.naturalWidth;
        let cropHeight = cropWidth / ratio;
        if (cropHeight > image.naturalHeight) {
          cropHeight = image.naturalHeight;
          cropWidth = cropHeight * ratio;
        }
        const outputWidth = Math.round(Math.min(width, cropWidth));
        const canvas = document.createElement('canvas');
        canvas.width = outputWidth;
        canvas.height = Math.round(outputWidth / ratio);
        const context = canvas.getContext('2d');
        if (!context) return reject(new Error('Não foi possível preparar essa imagem.'));
        context.drawImage(
          image,
          (image.naturalWidth - cropWidth) / 2,
          (image.naturalHeight - cropHeight) / 2,
          cropWidth,
          cropHeight,
          0,
          0,
          canvas.width,
          canvas.height
        );
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Foto publicada no próprio site (ex.: /exemplos-cardapio/pizza.webp) como data URL, para gravar no produto. */
export async function urlToDataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Foto não encontrada.');
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

/** Recorta o centro de uma imagem (data URL) num quadrado e reduz para `size` px em JPEG. */
export function squareDataUrl(dataUrl: string, size = 640, quality = 0.84) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error('Não foi possível abrir a imagem gerada.'));
    image.onload = () => {
      const crop = Math.min(image.naturalWidth, image.naturalHeight);
      const output = Math.min(size, crop);
      const canvas = document.createElement('canvas');
      canvas.width = output;
      canvas.height = output;
      const context = canvas.getContext('2d');
      if (!context) return reject(new Error('Não foi possível preparar a imagem.'));
      context.drawImage(
        image,
        (image.naturalWidth - crop) / 2,
        (image.naturalHeight - crop) / 2,
        crop,
        crop,
        0,
        0,
        output,
        output
      );
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    image.src = dataUrl;
  });
}

/**
 * Logo para a comanda impressa: mantém a proporção, lado maior em até `maxSide` px, fundo branco (a térmica
 * não imprime transparência) e PNG, que deixa as bordas do desenho nítidas. Aceita data URL ou arquivo.
 */
export async function receiptLogoImage(source: File | string, maxSide = 480) {
  if (source instanceof File && !ACCEPTED_IMAGE_TYPES.includes(source.type))
    throw new Error('Escolha uma imagem JPG, PNG ou WebP.');
  const url =
    typeof source === 'string'
      ? source
      : await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
          reader.onload = () => resolve(String(reader.result));
          reader.readAsDataURL(source);
        });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
    element.onload = () => resolve(element);
    element.src = url;
  });
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Não foi possível preparar essa imagem.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  // Logo cheia de detalhes (foto) fica menor em JPEG.
  return png.length <= 380_000 ? png : canvas.toDataURL('image/jpeg', 0.88);
}
