import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  describeStore,
  escapeHtml,
  MAX_PREVIEW_IMAGE_BYTES,
  pickPreviewImage,
  pickStoreImage,
  withPreview,
  type LinkPreview
} from './previaLink';

const INDEX =
  '<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>Delivery das Quebradas</title>\n    <meta name="description" content="Diagnóstico inteligente para delivery." />\n  </head>\n  <body><div id="root"></div></body>\n</html>\n';
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const base: LinkPreview = {
  title: 'Pizzaria',
  description: 'Boa',
  url: 'https://x.com.br/pedido/p',
  image: 'https://x.com.br/og-default.png',
  imageSize: { width: 1200, height: 630 },
  card: 'summary_large_image'
};

describe('escape de HTML', () => {
  it('escapa os cinco caracteres perigosos', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;'
    );
  });
});

describe('texto da prévia', () => {
  it('usa a descrição da loja ou um texto padrão com a cidade', () => {
    expect(
      describeStore({ name: 'Pizzaria  do   Zé', description: ' A melhor   da cidade ', city: 'Recife', state: 'PE' })
    ).toEqual({ title: 'Pizzaria do Zé', description: 'A melhor da cidade' });
    expect(describeStore({ name: 'Açaí', description: '', city: 'Recife', state: 'PE' }).description).toBe(
      'Cardápio de Açaí · Recife/PE. Veja os produtos e faça seu pedido online.'
    );
    expect(describeStore({ name: 'Açaí' }).description).toBe(
      'Cardápio de Açaí. Veja os produtos e faça seu pedido online.'
    );
    expect(describeStore({ name: 'X', description: 'y'.repeat(500) }).description.length).toBeLessThanOrEqual(200);
  });
});

describe('index.html com a prévia', () => {
  it('troca título e descrição e acrescenta as tags OG e do Twitter', () => {
    const html = withPreview(INDEX, base);
    expect(html).toContain('<title>Pizzaria · Cardápio</title>');
    expect(html).not.toContain('<title>Delivery das Quebradas');
    expect(html).not.toContain('Diagnóstico inteligente');
    expect(html.match(/<meta name="description"/g)).toHaveLength(1);
    for (const tag of [
      '<meta property="og:title" content="Pizzaria" />',
      '<meta property="og:description" content="Boa" />',
      '<meta property="og:url" content="https://x.com.br/pedido/p" />',
      '<meta property="og:image" content="https://x.com.br/og-default.png" />',
      '<meta property="og:image:width" content="1200" />',
      '<meta name="twitter:card" content="summary_large_image" />',
      '<link rel="canonical" href="https://x.com.br/pedido/p" />'
    ])
      expect(html).toContain(tag);
    expect(html.indexOf('og:title')).toBeLessThan(html.indexOf('</head>'));
    expect(html).toContain('<div id="root"></div>');
  });

  it('escapa nome e descrição com caracteres especiais e não interpreta "$&"', () => {
    const html = withPreview(INDEX, {
      ...base,
      title: `Açaí & Cia "Top" <script>alert(1)</script> $& $1 $'`,
      description: `Entrega "rápida" & <b>boa</b>`
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain(
      'content="Açaí &amp; Cia &quot;Top&quot; &lt;script&gt;alert(1)&lt;/script&gt; $&amp; $1 $&#39;"'
    );
    expect(html).toContain(
      '<title>Açaí &amp; Cia &quot;Top&quot; &lt;script&gt;alert(1)&lt;/script&gt; $&amp; $1 $&#39; · Cardápio</title>'
    );
    expect(html).toContain('content="Entrega &quot;rápida&quot; &amp; &lt;b&gt;boa&lt;/b&gt;"');
  });

  it('sem imageSize não declara medidas da imagem (foto do produto)', () => {
    expect(withPreview(INDEX, { ...base, imageSize: undefined, card: 'summary' })).not.toContain('og:image:width');
  });

  it('acrescenta a descrição quando o index não tem uma', () => {
    const html = withPreview(INDEX.replace(/<meta name="description"[^>]*>\n/, ''), base);
    expect(html.match(/<meta name="description" content="Boa" \/>/g)).toHaveLength(1);
  });
});

describe('imagem da prévia', () => {
  it('usa a primeira foto PNG ou JPEG de produto disponível', () => {
    const photo = pickPreviewImage([
      { available: true },
      { available: false, image: PNG },
      { available: true, image: 'data:image/webp;base64,AAAA' },
      { available: true, image: PNG }
    ]);
    expect(photo?.mime).toBe('image/png');
    expect(photo?.bytes.subarray(1, 4).toString()).toBe('PNG');
    expect(photo?.version).toHaveLength(8);
  });

  it('ignora foto grande demais e formato que o WhatsApp não mostra', () => {
    const big = `data:image/jpeg;base64,${Buffer.alloc(MAX_PREVIEW_IMAGE_BYTES + 1, 1).toString('base64')}`;
    expect(
      pickPreviewImage([
        { available: true, image: big },
        { available: true, image: 'data:image/svg+xml;base64,PHN2Zz4=' },
        { available: true, image: 'https://exemplo.com/a.png' }
      ])
    ).toBeNull();
  });
});

describe('rota /pedido/:slug', () => {
  const originalEnv = {
    data: process.env.DELIVERYDQ_DATA_DIR,
    web: process.env.DELIVERYDQ_WEB_DIR,
    url: process.env.PUBLIC_APP_URL
  };
  let pasta: string;
  let server: Server | undefined;
  let fechar: (() => void) | undefined;

  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };

  async function iniciar(business: Record<string, unknown>, products: Record<string, unknown>[]) {
    vi.resetModules();
    const repositorio = await import('../database/repository');
    fechar = repositorio.closeDatabases;
    await repositorio.writeCollection('businesses', [business]);
    await repositorio.writeCollection('menu-products', products);
    const { publicSlug } = await import('../routes/storefront');
    const { createApp } = await import('../app');
    server = createApp().listen(0);
    await new Promise((resolve) => server!.once('listening', resolve));
    return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, slug: publicSlug(business as never) };
  }

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'mp-og-'));
    writeFileSync(join(pasta, 'index.html'), INDEX);
    process.env.DELIVERYDQ_DATA_DIR = join(pasta, 'dados');
    process.env.DELIVERYDQ_WEB_DIR = pasta;
    delete process.env.PUBLIC_APP_URL;
  });

  afterEach(async () => {
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)));
    server = undefined;
    fechar?.();
    rmSync(pasta, { recursive: true, force: true });
    restore('DELIVERYDQ_DATA_DIR', originalEnv.data);
    restore('DELIVERYDQ_WEB_DIR', originalEnv.web);
    restore('PUBLIC_APP_URL', originalEnv.url);
  });

  it('responde o index.html com as tags da loja (nome com caracteres especiais) e a foto do produto', async () => {
    const business = {
      id: 'abcdef123456',
      name: 'Açaí & Cia "Top" <i>$&</i>',
      description: 'Peça "já" <agora>',
      city: 'São Paulo',
      state: 'SP',
      whatsapp: '',
      instagram: ''
    };
    const { base, slug } = await iniciar(business, [
      {
        id: 'p1',
        businessId: business.id,
        name: 'Açaí',
        description: '',
        category: 'Açaí',
        price: 15,
        available: true,
        image: PNG
      }
    ]);
    const resposta = await fetch(`${base}/pedido/${slug}`);
    const html = await resposta.text();
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get('content-type')).toContain('text/html');
    expect(html).toContain(
      '<meta property="og:title" content="Açaí &amp; Cia &quot;Top&quot; &lt;i&gt;$&amp;&lt;/i&gt;" />'
    );
    expect(html).toContain('<meta property="og:description" content="Peça &quot;já&quot; &lt;agora&gt;" />');
    expect(html).toContain(`<meta property="og:url" content="${base}/pedido/${slug}" />`);
    expect(html).toMatch(
      new RegExp(
        `og:image" content="${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/pedido/${slug}/imagem\\?v=[0-9a-f]{8}"`
      )
    );
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
    expect(html).toContain('<div id="root"></div>');
    const imagem = await fetch(`${base}/pedido/${slug}/imagem`);
    expect(imagem.headers.get('content-type')).toBe('image/png');
    expect(
      Buffer.from(await imagem.arrayBuffer())
        .subarray(1, 4)
        .toString()
    ).toBe('PNG');
  });

  it('sem foto de produto usa a imagem padrão da marca; PUBLIC_APP_URL define o endereço', async () => {
    process.env.PUBLIC_APP_URL = 'https://pedidos.exemplo.com.br/';
    const business = {
      id: 'zzzzzz999999',
      name: 'Lanchonete',
      description: '',
      city: 'Recife',
      state: 'PE',
      whatsapp: '',
      instagram: ''
    };
    const { base, slug } = await iniciar(business, [
      {
        id: 'p1',
        businessId: business.id,
        name: 'X-Burger',
        description: '',
        category: 'Lanches',
        price: 20,
        available: true
      }
    ]);
    const html = await (await fetch(`${base}/pedido/${slug}`)).text();
    expect(html).toContain('<meta property="og:image" content="https://pedidos.exemplo.com.br/og-default.png" />');
    expect(html).toContain('<meta property="og:url" content="https://pedidos.exemplo.com.br/pedido/' + slug + '" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('Cardápio de Lanchonete · Recife/PE.');
    const semFoto = await fetch(`${base}/pedido/${slug}/imagem`, { redirect: 'manual' });
    expect(semFoto.status).toBe(302);
    expect(semFoto.headers.get('location')).toBe('/og-default.png');
  });

  it('loja inexistente ainda abre o index.html (a tela mostra o erro) e as outras rotas seguem iguais', async () => {
    const business = {
      id: 'qqqqqq000000',
      name: 'Outra',
      description: '',
      city: '',
      state: '',
      whatsapp: '',
      instagram: ''
    };
    const { base } = await iniciar(business, []);
    const html = await (await fetch(`${base}/pedido/nao-existe`)).text();
    expect(html).toBe(INDEX);
    expect(await (await fetch(`${base}/pedido/status/abc`)).text()).toBe(INDEX);
    expect(await (await fetch(`${base}/`)).text()).toBe(INDEX);
  });
});

describe('miniatura da loja no link', () => {
  const png = (texto: string) => `data:image/png;base64,${Buffer.from(texto).toString('base64')}`;
  const produtos = [{ image: png('foto-produto'), available: true }];

  it('usa a logo da loja primeiro, depois a foto de perfil e por último a foto de produto', () => {
    expect(pickStoreImage(png('logo'), png('perfil'), produtos)?.bytes.toString()).toBe('logo');
    expect(pickStoreImage(undefined, png('perfil'), produtos)?.bytes.toString()).toBe('perfil');
    expect(pickStoreImage('', 'https://site.com/foto.jpg', produtos)?.bytes.toString()).toBe('foto-produto');
    expect(pickStoreImage(undefined, undefined, [])).toBeNull();
  });

  it('logo em formato que o WhatsApp não mostra (WebP) é ignorada', () => {
    const webp = `data:image/webp;base64,${Buffer.from('x').toString('base64')}`;
    expect(pickStoreImage(webp, undefined, produtos)?.bytes.toString()).toBe('foto-produto');
  });
});
