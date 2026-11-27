import { createHash } from 'node:crypto';

/**
 * Fotos do cardápio digital: ficam guardadas no banco como texto (data URL). Dentro dos dados do cardápio elas
 * deixavam a primeira abertura lenta (tudo chegava de uma vez, antes de mostrar qualquer coisa) e eram baixadas
 * de novo a cada atualização automática. Agora o cardápio manda só um endereço de cada foto, com a versão no
 * fim: o navegador baixa a foto quando ela aparece na tela e a guarda até a foto mudar.
 */

/** Só imagens comuns. SVG fica de fora: pode carregar script. */
const DATA_IMAGE = /^data:(image\/(?:png|jpe?g|webp|gif|avif));base64,([a-z0-9+/=\s]+)$/i;

export type PublicImageKind = 'produto' | 'logo' | 'capa';

// A mesma foto é conferida a cada atualização do cardápio: guarda a versão já calculada (pelo tamanho e o fim
// do texto, que muda com a foto) para não recalcular o resumo de centenas de KB toda vez.
const versions = new Map<string, string>();
const MAX_VERSIONS = 5_000;

export function imageVersion(data: string) {
  const key = `${data.length}:${data.slice(-96)}`;
  const cached = versions.get(key);
  if (cached) return cached;
  const version = createHash('sha1').update(data).digest('hex').slice(0, 12);
  if (versions.size >= MAX_VERSIONS) versions.clear();
  versions.set(key, version);
  return version;
}

/** Foto guardada como texto vira o endereço dela; foto que já é um endereço (ou nenhuma) fica como está. */
export function publicImageUrl(slug: string, kind: PublicImageKind, id: string, data: string | undefined) {
  if (!data || !DATA_IMAGE.test(data)) return data;
  return `/api/storefront/public/${encodeURIComponent(slug)}/imagem/${kind}/${encodeURIComponent(id)}?v=${imageVersion(data)}`;
}

export type FotoPronta = { type: string; body: Buffer; version: string };

/**
 * Fotos dos produtos já decodificadas, por loja, por alguns minutos. Sem isto, cada foto do cardápio lia o cardápio
 * inteiro da loja (com todas as fotos dentro): 50 fotos na tela eram 50 leituras completas. Agora a primeira foto lê
 * uma vez e as outras (e os próximos clientes) saem da memória. Foto trocada tem versão nova no endereço, e uma
 * versão desconhecida faz ler de novo na hora.
 */
const VALIDADE_MS = 5 * 60_000;
const LIMITE_BYTES = 96 * 1024 * 1024;
const fotosPorLoja = new Map<string, { ate: number; bytes: number; fotos: Map<string, FotoPronta> }>();
let bytesGuardados = 0;

export function guardarFotosDaLoja(
  businessId: string,
  produtos: { id: string; image?: string }[],
  agora = Date.now()
): Map<string, FotoPronta> {
  const fotos = new Map<string, FotoPronta>();
  let bytes = 0;
  for (const produto of produtos) {
    const image = decodeDataImage(produto.image);
    if (!image || !produto.image) continue;
    fotos.set(produto.id, { ...image, version: imageVersion(produto.image) });
    bytes += image.body.length;
  }
  const anterior = fotosPorLoja.get(businessId);
  if (anterior) bytesGuardados -= anterior.bytes;
  // Memória cheia: começa de novo (as lojas abertas agora voltam a ser guardadas no próximo pedido de foto).
  if (bytesGuardados + bytes > LIMITE_BYTES) {
    fotosPorLoja.clear();
    bytesGuardados = 0;
  }
  fotosPorLoja.set(businessId, { ate: agora + VALIDADE_MS, bytes, fotos });
  bytesGuardados += bytes;
  return fotos;
}

/** Fotos guardadas da loja, se ainda valem. */
export function fotosGuardadas(businessId: string, agora = Date.now()) {
  const guardadas = fotosPorLoja.get(businessId);
  return guardadas && guardadas.ate > agora ? guardadas.fotos : null;
}

/** Os bytes da foto guardada como texto, com o tipo dela. */
export function decodeDataImage(data: string | undefined) {
  const match = data ? DATA_IMAGE.exec(data) : null;
  if (!match) return null;
  return { type: match[1].toLowerCase(), body: Buffer.from(match[2], 'base64') };
}
