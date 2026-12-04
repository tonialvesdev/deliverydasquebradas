import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { NextFunction, Request, Response } from 'express';

/**
 * Hash (sha256) de cada <script> embutido no index.html, para a CSP liberar só esses.
 * O navegador troca CRLF por LF antes de calcular o hash (o build no Windows gera CRLF).
 */
export function inlineScriptHashes(html: string) {
  const hashes: string[] = [];
  for (const match of html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    hashes.push(`'sha256-${createHash('sha256').update(match[1], 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/**
 * Content-Security-Policy do sistema. O que importa é o script-src: só roda script
 * do próprio servidor, o do tema (por hash), o SDK da Meta (conexão do WhatsApp) e o
 * botão "Entrar com o Google" (script e folha de estilo em accounts.google.com/gsi).
 * Imagens, mapas (OpenStreetMap), CEP (BrasilAPI) e os checkouts dos gateways
 * usam https de terceiros, por isso img/connect/frame aceitam qualquer https.
 */
export function contentSecurityPolicy(scriptHashes: string[]) {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')} https://connect.facebook.net https://accounts.google.com/gsi/client`
      .replace(/\s+/g, ' ')
      .trim(),
    // React aplica estilos inline (style={...}) em vários componentes. As fontes são do próprio
    // servidor (src/styles/fontes.css): nenhum endereço de terceiros é liberado para estilo ou fonte.
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https:",
    "frame-src 'self' https:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https:",
    "frame-ancestors 'self'"
  ].join('; ');
}

/** Cabeçalhos de segurança para todas as respostas; CSP só quando há a interface (index.html). */
export function securityHeaders(webIndex?: string) {
  let csp = '';
  if (webIndex) {
    try {
      csp = contentSecurityPolicy(inlineScriptHashes(readFileSync(webIndex, 'utf8')));
    } catch {
      csp = '';
    }
  }
  return (req: Request, res: Response, next: NextFunction) => {
    // O navegador não "adivinha" tipos de arquivo, o sistema não pode ser embutido em sites de
    // terceiros e o endereço completo não vaza em links.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Localização só para o próprio site (o cliente usa "minha localização" no app, o entregador no trabalho); o
    // site é uma página só (SPA), então a regra vale para todas as rotas. Sites de fora nunca pedem.
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (csp) res.setHeader('Content-Security-Policy', csp);
    // HSTS só em HTTPS (com TRUST_PROXY, req.secure considera o X-Forwarded-Proto do proxy).
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/** Cache dos arquivos da interface: os de /assets têm hash no nome e nunca mudam; o HTML sempre é conferido. */
export function webCacheHeaders(res: Response, file: string) {
  const normalized = file.replace(/\\/g, '/');
  if (normalized.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  else if (normalized.endsWith('/sw.js') || normalized.endsWith('.html') || normalized.endsWith('.webmanifest'))
    res.setHeader('Cache-Control', 'no-cache');
}
