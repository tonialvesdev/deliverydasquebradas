import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import parseRange from 'range-parser';

/**
 * Vários pedaços de um arquivo numa resposta só (Range: bytes=0-99,500-599 → 206 multipart/byteranges).
 * O express.static atende um pedaço só; com mais de um, devolvia o arquivo inteiro. O atualizador do app desktop
 * pede só os blocos que mudaram entre as versões (alguns MB) assim, e com o arquivo inteiro desistia e baixava o
 * instalador todo (mais de 120 MB). Um pedaço só, ou nenhum, segue para o express.static.
 */
export function multiRangeFiles(directory: string) {
  const root = path.resolve(directory);
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.range;
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !header || !header.includes(',')) return next();
    let file: string;
    try {
      file = path.resolve(root, `.${decodeURIComponent(req.path)}`);
    } catch {
      return next();
    }
    if (!file.startsWith(root + path.sep)) return next();
    let size: number;
    try {
      const info = statSync(file);
      if (!info.isFile()) return next();
      size = info.size;
    } catch {
      return next();
    }
    // Sem juntar nem reordenar: o atualizador lê os pedaços na ordem em que pediu.
    const ranges = parseRange(size, header);
    if (ranges === -2 || !Array.isArray(ranges) || ranges.type !== 'bytes' || ranges.length < 2) return next();
    if (ranges.length > 2000) return next();

    const boundary = randomBytes(12).toString('hex');
    const partHeader = (start: number, end: number, first: boolean) =>
      `${first ? '' : '\r\n'}--${boundary}\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${start}-${end}/${size}\r\n\r\n`;
    const closing = `\r\n--${boundary}--\r\n`;
    const length =
      ranges.reduce(
        (sum, range, index) =>
          sum + Buffer.byteLength(partHeader(range.start, range.end, index === 0)) + range.end - range.start + 1,
        0
      ) + Buffer.byteLength(closing);

    res.status(206);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', `multipart/byteranges; boundary=${boundary}`);
    res.setHeader('Content-Length', String(length));
    if (req.method === 'HEAD') return res.end();

    let index = 0;
    const sendNext = () => {
      if (index >= ranges.length) return res.end(closing);
      const range = ranges[index];
      res.write(partHeader(range.start, range.end, index === 0));
      index++;
      const stream = createReadStream(file, { start: range.start, end: range.end });
      stream.on('error', () => res.destroy());
      stream.on('end', sendNext);
      stream.pipe(res, { end: false });
    };
    res.on('close', () => {
      index = ranges.length;
    });
    sendNext();
  };
}
