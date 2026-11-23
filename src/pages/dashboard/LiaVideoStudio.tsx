import { useEffect, useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../components/motion';
import { api } from '../../services/api/client';
import type { MenuProduct } from '../../types';
import { startingPrice } from '../../utils/productOptions';
import { downloadBlob, drawProductReel, fileSlug, recordCanvas, REEL } from '../../utils/videoReel';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MAX_CALL = 40;
/** Quadro mostrado com movimento reduzido: tudo já entrou. */
const HELD_FRAME = 4;

/** Só foto guardada no sistema: uma imagem de outro site impediria o navegador de gravar o vídeo. */
function loadPhoto(source?: string) {
  if (!source?.startsWith('data:image/')) return Promise.resolve(undefined);
  return new Promise<HTMLImageElement | undefined>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(undefined);
    image.src = source;
  });
}

const priceOf = (product: MenuProduct) =>
  product.optionGroups?.some((group) => group.min > 0)
    ? `A partir de ${money(startingPrice(product))}`
    : money(product.price);

/** Estúdio da Lia: Reel vertical de um produto do cardápio, com nome, foto e preço cadastrados. */
export function LiaVideoStudio({ businessName }: { businessName: string }) {
  const [products, setProducts] = useState<MenuProduct[] | null>(null);
  const [storeName, setStoreName] = useState(businessName);
  const [productId, setProductId] = useState('');
  const [callToAction, setCallToAction] = useState('Peça agora');
  const [accent, setAccent] = useState('#ffd11a');
  const [photo, setPhoto] = useState<HTMLImageElement | undefined>();
  const [recording, setRecording] = useState(false);
  const [feedback, setFeedback] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    api
      .storefrontAdmin()
      .then((value) => {
        if (!active) return;
        const onSale = value.products.filter((product) => product.available && !product.soldOut);
        setProducts(onSale);
        setProductId((onSale.find((product) => product.image) ?? onSale[0])?.id ?? '');
      })
      .catch(() => {
        if (active) setProducts([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const product = useMemo(() => products?.find((item) => item.id === productId), [products, productId]);

  useEffect(() => {
    let active = true;
    void loadPhoto(product?.image).then((image) => {
      if (active) setPhoto(image);
    });
    return () => {
      active = false;
    };
  }, [product]);

  const reel = useMemo(
    () =>
      product && {
        name: product.name,
        priceLabel: priceOf(product),
        callToAction: callToAction.trim() || 'Peça agora',
        storeName,
        accent,
        image: photo
      },
    [product, callToAction, storeName, accent, photo]
  );

  // Prévia: repete sozinha, ou fica parada no quadro completo para quem prefere menos movimento.
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !reel || recording) return;
    if (prefersReducedMotion()) {
      drawProductReel(context, reel, HELD_FRAME);
      return;
    }
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      drawProductReel(context, reel, ((now - began) / 1000) % REEL.seconds);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [reel, recording]);

  const record = async () => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context || !reel || !product) return;
    setRecording(true);
    setFeedback('');
    try {
      const { blob, extension } = await recordCanvas(canvas.current, (time) => drawProductReel(context, reel, time));
      downloadBlob(blob, `reel-${fileSlug(product.name)}.${extension}`);
      setFeedback(
        extension === 'mp4'
          ? 'Vídeo em MP4 baixado.'
          : 'Vídeo baixado em WebM, porque este navegador não grava MP4. Para postar no Instagram, gere de novo no Chrome ou no Edge.'
      );
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível gravar o vídeo.');
    } finally {
      setRecording(false);
    }
  };

  return (
    <section className="agent-image-studio lia-video-studio" aria-label="Criar vídeo">
      <strong>Criar vídeo do produto</strong>
      {products === null && <small className="ui-loading">Carregando o cardápio…</small>}
      {products?.length === 0 && <small>Cadastre um produto à venda no cardápio para criar o vídeo.</small>}
      {products && products.length > 0 && (
        <>
          <div className="lia-video-fields">
            <label>
              <span>Produto</span>
              <select value={productId} disabled={recording} onChange={(event) => setProductId(event.target.value)}>
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Chamada</span>
              <input
                value={callToAction}
                maxLength={MAX_CALL}
                disabled={recording}
                onChange={(event) => setCallToAction(event.target.value)}
              />
            </label>
            <label>
              <span>Nome da loja</span>
              <input
                value={storeName}
                maxLength={60}
                disabled={recording}
                onChange={(event) => setStoreName(event.target.value)}
              />
            </label>
            <label>
              <span>Cor do preço</span>
              <input
                type="color"
                value={accent}
                disabled={recording}
                onChange={(event) => setAccent(event.target.value)}
              />
            </label>
          </div>
          {product && !photo && (
            <small>Este produto não tem foto no cardápio. O vídeo sai só com o texto, mas com foto vende melhor.</small>
          )}
          <canvas
            ref={canvas}
            className="lia-video-preview"
            width={REEL.width}
            height={REEL.height}
            role="img"
            aria-label={product ? `Prévia do vídeo de ${product.name}` : 'Prévia do vídeo'}
          />
          <button type="button" disabled={recording || !product} onClick={() => void record()}>
            {recording ? `Gravando… mantenha esta aba aberta (${REEL.seconds} s)` : 'Baixar vídeo'}
          </button>
          <small>Nome, foto e preço vêm do cardápio. Para mudar, edite o produto.</small>
          {feedback && <small role="status">{feedback}</small>}
        </>
      )}
    </section>
  );
}
