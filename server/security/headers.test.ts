import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { contentSecurityPolicy, inlineScriptHashes, webCacheHeaders } from './headers';

const sha = (text: string) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

describe('cabeçalhos de segurança', () => {
  it('libera por hash só os scripts embutidos, não os externos', () => {
    const html =
      '<head><script>\n  tema();\n</script><script type="module" src="/assets/a.js"></script></head><body><script>x()</script></body>';
    expect(inlineScriptHashes(html)).toEqual([sha('\n  tema();\n'), sha('x()')]);
  });

  it('o hash ignora CRLF, como o navegador', () => {
    expect(inlineScriptHashes('<script>\r\n  tema();\r\n</script>')).toEqual([sha('\n  tema();\n')]);
  });

  it('a CSP não aceita script inline sem hash nem eval', () => {
    const csp = contentSecurityPolicy(["'sha256-abc'"]);
    const scriptSrc = csp.split('; ').find((part) => part.startsWith('script-src'))!;
    expect(scriptSrc).toBe(
      "script-src 'self' 'sha256-abc' https://connect.facebook.net https://accounts.google.com/gsi/client"
    );
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'self'");
  });

  it('fontes vêm só do próprio servidor; estilo de fora, só o do botão do Google', () => {
    const csp = contentSecurityPolicy([]);
    const parte = (nome: string) => csp.split('; ').find((item) => item.startsWith(nome));
    expect(parte('font-src')).toBe("font-src 'self' data:");
    expect(parte('style-src')).toBe("style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style");
    expect(csp).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it('assets com hash ficam em cache por um ano; HTML e sw.js sempre conferidos', () => {
    const headers = (file: string) => {
      const setHeader = vi.fn();
      webCacheHeaders({ setHeader } as unknown as Response, file);
      return setHeader.mock.calls[0]?.[1];
    };
    expect(headers('C:\\app\\dist\\assets\\index-abc.js')).toBe('public, max-age=31536000, immutable');
    expect(headers('/srv/dist/sw.js')).toBe('no-cache');
    expect(headers('/srv/dist/index.html')).toBe('no-cache');
    expect(headers('/srv/dist/favicon.svg')).toBeUndefined();
  });
});
