import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { multiRangeFiles } from './multiRange';

describe('vários pedaços do instalador numa resposta (download só do que mudou)', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'multirange-'));
  const content = Buffer.from(Array.from({ length: 5000 }, (_, index) => index % 251));
  let base = '';
  let close = () => undefined as void;

  beforeAll(async () => {
    writeFileSync(path.join(directory, 'MaisPedidos Setup 1.0.0.exe'), content);
    const app = express();
    app.use('/downloads', multiRangeFiles(directory));
    app.use('/downloads', express.static(directory));
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/downloads/`;
    close = () => void server.close();
  });
  afterAll(() => {
    close();
    rmSync(directory, { recursive: true, force: true });
  });

  it('devolve cada pedaço com o seu cabeçalho, na ordem pedida', async () => {
    const response = await fetch(`${base}MaisPedidos%20Setup%201.0.0.exe`, {
      headers: { Range: 'bytes=4000-4009,0-4,100-199' }
    });
    expect(response.status).toBe(206);
    const boundary = /boundary=(\w+)/.exec(response.headers.get('content-type') ?? '')?.[1];
    expect(boundary).toBeTruthy();
    const body = Buffer.from(await response.arrayBuffer());
    expect(Number(response.headers.get('content-length'))).toBe(body.length);

    const text = body.toString('latin1');
    const parts = text.split(`--${boundary}`).slice(1, -1);
    expect(parts).toHaveLength(3);
    const expected = [
      [4000, 4009],
      [0, 4],
      [100, 199]
    ];
    parts.forEach((part, index) => {
      const [start, end] = expected[index];
      const [headers, data] = part.replace(/^\r\n/, '').split('\r\n\r\n');
      expect(headers).toContain(`Content-Range: bytes ${start}-${end}/${content.length}`);
      expect(Buffer.from(data.replace(/\r\n$/, ''), 'latin1')).toEqual(content.subarray(start, end + 1));
    });
    // Começa direto no separador (sem linha em branco antes) e termina com o separador final.
    expect(text.startsWith(`--${boundary}\r\n`)).toBe(true);
    expect(text.endsWith(`\r\n--${boundary}--\r\n`)).toBe(true);
  });

  it('um pedaço só continua com o express.static', async () => {
    const response = await fetch(`${base}MaisPedidos%20Setup%201.0.0.exe`, { headers: { Range: 'bytes=10-19' } });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe(`bytes 10-19/${content.length}`);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(content.subarray(10, 20));
  });

  it('não sai da pasta de downloads', async () => {
    const response = await fetch(`${base}..%2F..%2Fetc%2Fpasswd`, { headers: { Range: 'bytes=0-1,2-3' } });
    expect(response.status).toBe(404);
  });
});
