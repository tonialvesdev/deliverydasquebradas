/**
 * Prepara uma foto escolhida pelo usuário para gravar no sistema: recorta o
 * centro num quadrado e reduz para `size` px em JPEG. Uma foto de celular de
 * vários MB vira algo em torno de 50–150 KB, que cabe no banco e carrega rápido.
 */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function squareImage(file: File, { size, maxBytes = 10 * 1024 * 1024, quality = 0.84 }: { size: number; maxBytes?: number; quality?: number }): Promise<string> {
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
