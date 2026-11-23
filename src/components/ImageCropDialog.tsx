import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type Props = {
  /** Imagem escolhida (data URL). */
  source: string;
  title: string;
  /** Proporção largura/altura do recorte (1 = quadrado; 12/5 = capa). */
  aspect: number;
  /** Tamanho final em pixels (a largura; a altura sai da proporção). */
  outputWidth: number;
  /** Recorte redondo na tela (logo): só a visualização; a imagem salva continua quadrada. */
  round?: boolean;
  onConfirm: (dataUrl: string) => void;
  onCancel: () => void;
};

type View = { zoom: number; x: number; y: number };

/**
 * Recortar a imagem antes de usar: a pessoa arrasta para posicionar e ajusta o zoom dentro de uma moldura no
 * formato final (quadrado para a logo, faixa larga para a capa). Teclado: setas movem, + e − aproximam.
 */
export function ImageCropDialog({ source, title, aspect, outputWidth, round, onConfirm, onCancel }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const drag = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const element = new Image();
    element.onload = () => setImage(element);
    element.src = source;
  }, [source]);

  // A moldura ocupa a largura disponível, na proporção pedida.
  useEffect(() => {
    const measure = () => {
      const width = frameRef.current?.clientWidth ?? 0;
      setFrame({ width, height: width / aspect });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [aspect]);

  /** Escala que faz a imagem cobrir a moldura inteira (zoom 1). */
  const baseScale =
    image && frame.width ? Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight) : 1;

  /** A imagem nunca deixa espaço vazio dentro da moldura. */
  const clamp = useCallback(
    (next: View): View => {
      if (!image) return next;
      const scale = baseScale * next.zoom;
      const minX = frame.width - image.naturalWidth * scale;
      const minY = frame.height - image.naturalHeight * scale;
      return { zoom: next.zoom, x: Math.min(0, Math.max(minX, next.x)), y: Math.min(0, Math.max(minY, next.y)) };
    },
    [baseScale, frame, image]
  );

  // Começa centralizada.
  useEffect(() => {
    if (!image || !frame.width) return;
    const scale = baseScale;
    setView(
      clamp({
        zoom: 1,
        x: (frame.width - image.naturalWidth * scale) / 2,
        y: (frame.height - image.naturalHeight * scale) / 2
      })
    );
  }, [image, frame, baseScale, clamp]);

  /** Muda o zoom mantendo o centro da moldura no mesmo ponto da imagem. */
  const setZoom = (zoom: number) => {
    const next = Math.min(4, Math.max(1, zoom));
    setView((current) => {
      const oldScale = baseScale * current.zoom;
      const newScale = baseScale * next;
      const centerX = (frame.width / 2 - current.x) / oldScale;
      const centerY = (frame.height / 2 - current.y) / oldScale;
      return clamp({ zoom: next, x: frame.width / 2 - centerX * newScale, y: frame.height / 2 - centerY * newScale });
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, x: view.x, y: view.y };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const { startX, startY, x, y } = drag.current;
    setView((current) => clamp({ ...current, x: x + event.clientX - startX, y: y + event.clientY - startY }));
  };
  const onPointerUp = () => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 30 : 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step]
    };
    if (moves[event.key]) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      setView((current) => clamp({ ...current, x: current.x + dx, y: current.y + dy }));
    } else if (event.key === '+' || event.key === '=') setZoom(view.zoom + 0.1);
    else if (event.key === '-') setZoom(view.zoom - 0.1);
  };

  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [onCancel]);

  const confirm = () => {
    if (!image) return;
    const scale = baseScale * view.zoom;
    const sourceX = -view.x / scale;
    const sourceY = -view.y / scale;
    const sourceWidth = frame.width / scale;
    const sourceHeight = frame.height / scale;
    // Não amplia além da resolução da foto (ficaria borrada).
    const width = Math.round(Math.min(outputWidth, sourceWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, Math.round(width / aspect));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    onConfirm(canvas.toDataURL('image/jpeg', 0.84));
  };

  const scale = baseScale * view.zoom;
  return (
    <div
      className="crop-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onCancel()}
    >
      <div className="crop-dialog" role="dialog" aria-modal="true" aria-labelledby="crop-title">
        <header>
          <strong id="crop-title">{title}</strong>
          <small>Arraste para posicionar e use o zoom para aproximar.</small>
        </header>
        <div
          ref={frameRef}
          className={`crop-frame ${round ? 'is-round' : ''}`}
          style={{ height: frame.height || undefined, aspectRatio: frame.height ? undefined : String(aspect) }}
          tabIndex={0}
          role="application"
          aria-label="Área de recorte: arraste ou use as setas para posicionar"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={(event) => setZoom(view.zoom + (event.deltaY < 0 ? 0.1 : -0.1))}
          onKeyDown={onKeyDown}
        >
          {image && (
            <img
              src={source}
              alt=""
              draggable={false}
              style={{
                width: image.naturalWidth * scale,
                height: image.naturalHeight * scale,
                transform: `translate(${view.x}px, ${view.y}px)`
              }}
            />
          )}
        </div>
        <label className="crop-zoom">
          <span>Zoom</span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={view.zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </label>
        <footer>
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="is-primary" onClick={confirm} disabled={!image}>
            Usar imagem
          </button>
        </footer>
      </div>
    </div>
  );
}
