import QRCode from 'qrcode';
import { PREFIXO_DO_QR, type CheckinDaLoja } from '../../utils/checkinQr';
import { ensureDesktopPrinter, printHtml, receiptWidthDots } from '../../utils/thermalPrint';

/**
 * Folha do check-in para a térmica: o QR, os 6 números (para digitar sem câmera) e até quando vale. O entregador da
 * rede lê o QR no app ao chegar na loja.
 */
export async function imprimirCheckin(checkin: CheckinDaLoja, businessId: string, businessName: string) {
  const qr = await QRCode.toDataURL(`${PREFIXO_DO_QR}${checkin.codigo}`, {
    margin: 1,
    width: 360,
    errorCorrectionLevel: 'M'
  });
  const settings = await ensureDesktopPrinter(businessId);
  const largura = receiptWidthDots(settings);
  const validade = new Date(checkin.expiraEm).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
  const seguro = (texto: string) =>
    texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]!);
  const driver = !(settings.connection === 'port' && settings.port);
  const zoom = driver ? `html{zoom:${(96 / 203).toFixed(4)}}@page{size:${largura === 384 ? 58 : 80}mm auto;margin:0}` : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Check-in</title><style>${zoom}body{width:${largura}px;margin:0;font:700 26px/1.25 Arial,sans-serif;color:#000;text-align:center}h1{font-size:34px;margin:8px 0}p{margin:6px 0}img{width:${Math.round(largura * 0.8)}px;height:auto;image-rendering:pixelated}.codigo{font-size:52px;letter-spacing:8px;margin:10px 0}.leve{font-weight:400;font-size:22px}</style></head><body>
<h1>Check-in do entregador</h1>
<p>${seguro(businessName)}</p>
<img src="${qr}" alt="">
<p class="leve">Sem câmera? Digite:</p>
<p class="codigo">${checkin.codigo}</p>
<p class="leve">Vale até ${validade}</p>
<p class="leve">Delivery das Quebradas</p>
</body></html>`;
  return printHtml(html, settings, `deliverydq-checkin-${checkin.codigo}`, businessId);
}
