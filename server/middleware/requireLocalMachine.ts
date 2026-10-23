import type { NextFunction, Request, Response } from 'express';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// Proxies e túneis (Vite em desenvolvimento, Cloudflare Tunnel) conectam pelo próprio
// computador, mas dizem quem é o visitante real nestes cabeçalhos.
const FORWARDING_HEADERS = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip', 'forwarded'];

/** A requisição veio deste computador, e não de um celular na rede ou de fora pela internet. */
export function isLocalMachineRequest(req: Request) {
  if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false;
  return FORWARDING_HEADERS.every((header) => {
    const value = req.header(header);
    if (!value) return true;
    if (header !== 'x-forwarded-for') return false;
    return value.split(',').every((address) => LOOPBACK.has(address.trim()));
  });
}

/** Operações sobre o banco inteiro (cópia, restauração) só valem para quem está no computador do sistema. */
export function requireLocalMachine(req: Request, res: Response, next: NextFunction) {
  if (!isLocalMachineRequest(req)) {
    return res.status(403).json({ message: 'Disponível somente no computador onde o MaisPedido está instalado.' });
  }
  next();
}
