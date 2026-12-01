import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Icon } from '../Icon';

/** Endereço público do sistema (o do build ou o desta página). */
export const enderecoPublico = () =>
  String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');

const dominio = () => enderecoPublico().replace(/^https?:\/\//, '');

/** Cartão para redes sociais (QR Code + nome da loja) desenhado num canvas: vira PNG para baixar. */
async function desenharCartao(link: string, loja: string) {
  const largura = 1080;
  const altura = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f6f5f4';
  g.fillRect(0, 0, largura, altura);
  g.fillStyle = '#fcbe14';
  g.fillRect(0, 0, largura, 26);
  g.fillStyle = '#111111';
  g.textAlign = 'center';
  g.font = '800 46px "Segoe UI", system-ui, sans-serif';
  g.fillText('CARDÁPIO DIGITAL', largura / 2, 150);
  g.font = '700 64px "Segoe UI", system-ui, sans-serif';
  g.fillText(loja.length > 26 ? `${loja.slice(0, 25)}…` : loja, largura / 2, 240);
  const qr = new Image();
  qr.src = await QRCode.toDataURL(link, { margin: 1, width: 640, errorCorrectionLevel: 'M' });
  await qr.decode();
  g.fillStyle = '#ffffff';
  g.fillRect(190, 310, 700, 700);
  g.drawImage(qr, 220, 340, 640, 640);
  g.fillStyle = '#333333';
  g.font = '500 38px "Segoe UI", system-ui, sans-serif';
  g.fillText('Aponte a câmera do celular e faça seu pedido', largura / 2, 1100);
  g.fillStyle = '#6b6b6b';
  g.font = '500 30px "Segoe UI", system-ui, sans-serif';
  g.fillText(link.replace(/^https?:\/\//, ''), largura / 2, 1170);
  g.font = '600 28px "Segoe UI", system-ui, sans-serif';
  g.fillText(`Feito com Delivery das Quebradas · ${dominio()}`, largura / 2, 1290);
  return canvas.toDataURL('image/png');
}

/** Imprime só o cartão (num quadro invisível): funciona no navegador e no app instalado. */
function imprimirImagem(src: string, titulo: string) {
  const quadro = document.createElement('iframe');
  quadro.style.position = 'fixed';
  quadro.style.width = '0';
  quadro.style.height = '0';
  quadro.style.border = '0';
  quadro.setAttribute('aria-hidden', 'true');
  document.body.appendChild(quadro);
  const doc = quadro.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><title>${titulo.replace(/[<>&]/g, '')}</title><style>@page{margin:12mm}body{margin:0;display:grid;place-items:center}img{width:120mm;height:auto}</style></head><body><img alt="" src="${src}"></body></html>`
  );
  doc.close();
  const img = doc.querySelector('img')!;
  const imprimir = () => {
    quadro.contentWindow?.focus();
    quadro.contentWindow?.print();
    window.setTimeout(() => quadro.remove(), 1000);
  };
  if (img.complete) imprimir();
  else img.onload = imprimir;
}

/**
 * O link do cardápio digital da loja: copiar, mandar pelo WhatsApp, abrir e o cartão com QR Code
 * para redes sociais (baixar ou imprimir). Cada loja tem o seu link, /pedido/<nome-da-loja>.
 */
export function CardapioDigitalDialog({ slug, loja, onClose }: { slug: string; loja: string; onClose: () => void }) {
  const link = `${enderecoPublico()}/pedido/${slug}`;
  const [copiado, setCopiado] = useState(false);
  const [qr, setQr] = useState('');
  const [cartao, setCartao] = useState('');
  const fechar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    fechar.current?.focus();
    void QRCode.toDataURL(link, { margin: 1, width: 240 }).then(setQr);
    void desenharCartao(link, loja).then(setCartao);
    const tecla = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [link, loja, onClose]);

  const copiar = () =>
    void navigator.clipboard
      ?.writeText(link)
      .then(() => {
        setCopiado(true);
        window.setTimeout(() => setCopiado(false), 2500);
      })
      .catch(() => undefined);
  const mensagem = `Peça pelo nosso cardápio digital: ${link}`;

  return (
    <div className="cardapio-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="cardapio-dialog" role="dialog" aria-modal="true" aria-labelledby="cardapio-titulo">
        <header className="cardapio-topo">
          <span className="cardapio-celular" aria-hidden="true">
            <Icon name="cart" />
          </span>
          <button ref={fechar} type="button" className="cardapio-fechar" onClick={onClose} aria-label="Fechar">
            <Icon name="close" />
          </button>
        </header>
        <div className="cardapio-corpo">
          <h2 id="cardapio-titulo">O link do seu cardápio digital</h2>
          <p>É o endereço só da sua loja. Copie e cole onde quiser: WhatsApp, Instagram, Google, iFood…</p>
          <input
            className="cardapio-link"
            readOnly
            value={link}
            onFocus={(event) => event.target.select()}
            aria-label="Link do cardápio"
          />
          <div className="cardapio-acoes">
            <a
              className="cardapio-whatsapp"
              href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="chat" /> Enviar link
            </a>
            <button type="button" className="cardapio-copiar" onClick={copiar}>
              {copiado ? 'Link copiado' : 'Copiar'}
            </button>
          </div>
          <a className="cardapio-abrir" href={link} target="_blank" rel="noopener noreferrer">
            <Icon name="external" /> Abrir cardápio
          </a>

          <div className="cardapio-social">
            {qr ? <img src={qr} alt="QR Code do cardápio" width={96} height={96} /> : <span />}
            <div>
              <strong>Cardápio digital para redes sociais</strong>
              <span>Aponte a câmera do celular para o QR Code e faça seu pedido.</span>
              <small>{loja}</small>
            </div>
          </div>
          <div className="cardapio-social-acoes">
            <a
              href={cartao || undefined}
              download={`cardapio-${slug}.png`}
              aria-disabled={!cartao}
              title="Baixar a imagem (1080 × 1350, para Instagram e WhatsApp)"
            >
              <Icon name="download" />
              <span>Baixar</span>
            </a>
            <button type="button" disabled={!cartao} onClick={() => imprimirImagem(cartao, `Cardápio ${loja}`)}>
              <Icon name="printer" />
              <span>Imprimir</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
