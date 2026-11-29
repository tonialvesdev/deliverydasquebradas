/**
 * Gera src/dark.generated.css: o tema "Noite" derivado do CSS claro.
 *
 * Em vez de manter uma segunda folha de estilos à mão, cada regra que usa cor
 * ganha uma versão `:root[data-theme="dark"] <seletor>` com as cores remapeadas
 * por papel (fundo, texto, borda, sombra). Os acentos da marca (verde-limão,
 * âmbar) são mantidos; superfícies e textos neutros são invertidos.
 *
 * Rode `npm run theme:dark` depois de editar qualquer CSS de src/ (ele também refaz o
 * src/styles/publico.generated.css). O `npm run build` já regenera os dois.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Mesma ordem de importação do src/styles/index.css: a cascata do tema escuro segue a do claro.
const STYLES = path.join(root, 'src', 'styles');
const OUTPUT_NAME = 'dark.generated.css';
const OUTPUT = path.join(STYLES, OUTPUT_NAME);
/**
 * Mesma ordem da cascata clara: a lista de @import de src/styles/index.css (sem
 * fontes externas nem o próprio arquivo gerado), mais o CSS da vitrine, que a
 * página carrega por conta própria.
 */
const SOURCES = [
  ...[...fs.readFileSync(path.join(STYLES, 'index.css'), 'utf8').matchAll(/@import '\.\/([^']+)';/g)]
    .map((match) => `styles/${match[1]}`)
    // *-noite.css já é o ajuste feito à mão do tema noturno: não passa pelo gerador.
    .filter((file) => file !== `styles/${OUTPUT_NAME}` && !file.endsWith('-noite.css')),
  'pages/storefront.css',
  'pages/courier.css'
];
const SCOPE = ':root[data-theme="dark"]';
const ON_BRAND = '#0f0f0f';
const BRAND_TEXT = '#4d6300';
const BRAND = { r: 197, g: 252, b: 20 };
const PAGE = '#101010';
const PAGE_TEXT = '#f2f2f2';

/* ---------- cores ---------- */

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return {
    r: Math.round(channel(h + 1 / 3) * 255),
    g: Math.round(channel(h) * 255),
    b: Math.round(channel(h - 1 / 3) * 255)
  };
}

function parseColor(token) {
  const text = token.trim().toLowerCase();
  if (text === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (text === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (text.startsWith('#')) {
    let hex = text.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
    };
  }
  const match = text.match(/^(rgba?|hsla?)\(([^)]*)\)$/);
  if (!match) return null;
  const parts = match[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.some((part) => part.includes('var('))) return null;
  const num = (value, scale = 1) => (value.endsWith('%') ? (parseFloat(value) / 100) * scale : parseFloat(value));
  const alpha = parts[3] === undefined ? 1 : num(parts[3], 1);
  if (match[1].startsWith('rgb'))
    return {
      r: Math.round(num(parts[0], 255)),
      g: Math.round(num(parts[1], 255)),
      b: Math.round(num(parts[2], 255)),
      a: alpha
    };
  const { r, g, b } = hslToRgb(
    parseFloat(parts[0]),
    num(parts[1], 1) > 1 ? num(parts[1], 1) / 100 : num(parts[1], 1),
    num(parts[2], 1) > 1 ? num(parts[2], 1) / 100 : num(parts[2], 1)
  );
  return { r, g, b, a: alpha };
}

function formatColor({ r, g, b, a }) {
  if (a >= 0.999)
    return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`;
}

function luminance({ r, g, b }) {
  const lin = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const isAccent = ({ s, l }) => s > 0.35 && l > 0.3 && l < 0.78;

function remap(color, kind) {
  let { h, s, l } = rgbToHsl(color.r, color.g, color.b);
  // Papéis fixos da marca: o texto sobre o verde não inverte, e o texto verde-oliva do tema claro vira o verde.
  const hex = formatColor({ ...color, a: 1 });
  if (kind === 'text' && (hex === ON_BRAND || hex === '#c5fc14' || hex === '#a3d60b')) return color;
  if (kind === 'text' && hex === BRAND_TEXT) return { ...BRAND, a: color.a };
  // Cinzas continuam neutros: o fundo noturno é grafite.
  const neutral = s < 0.15;
  if (neutral) s = 0;
  const hsl = { h, s, l };
  let next = null;

  if (kind === 'shadow') {
    if (l < 0.5) next = { ...color, a: clamp(color.a * 1.7, 0, 0.75) };
    else next = { ...color, r: 255, g: 255, b: 255, a: color.a * 0.1 };
    return next;
  }
  if (kind === 'bg') {
    if (isAccent(hsl) || l < 0.5) return color;
    let nl;
    if (l >= 0.9)
      nl = 0.065 + (l - 0.9) * 0.41; // #fff vira #1b1b1b, e o fundo claro vira #101010.
    else nl = 0.24 + (0.9 - l) * 0.55;
    next = { ...hslToRgb(h, s * 0.55, nl), a: color.a };
  } else if (kind === 'border') {
    // Bordas pastel (ex.: amarelo-claro) não são destaque: escurecem como as neutras.
    if ((isAccent(hsl) && l < 0.7) || l < 0.35) return color;
    const nl = l >= 0.7 ? 0.2 + (1 - l) * 0.5 : 0.3 + (0.7 - l) * 0.2;
    next = { ...hslToRgb(h, s * 0.5, nl), a: color.a };
  } else {
    // texto, ícones e traços
    if (l >= 0.78 && !isAccent(hsl)) return color;
    if (isAccent(hsl)) next = { ...hslToRgb(h, Math.min(s, 0.9), Math.max(l, 0.68)), a: color.a };
    // Piso de 0,7: o cinza de apoio fica em ~#b3b3b3 (8:1 sobre o fundo noturno), legível em letra pequena.
    else next = { ...hslToRgb(h, s * 0.5, clamp(0.95 - l * 0.85, 0.7, 0.93)), a: color.a };
  }
  return next;
}

/* ---------- valores ---------- */

const COLOR_TOKEN = /#[0-9a-fA-F]{3,8}\b|rgba?\([^()]*\)|hsla?\([^()]*\)|\b(?:white|black)\b/gi;

const PROPERTY_KINDS = [
  [/^(background|background-color|background-image|scrollbar-color)$/, 'bg'],
  [
    /^(border|border-(top|right|bottom|left|inline|block)(-\w+)?|border-color|outline|outline-color|column-rule|border-block\w*|border-inline\w*)$/,
    'border'
  ],
  [/^(box-shadow|text-shadow|filter|drop-shadow)$/, 'shadow'],
  [/^(color|fill|stroke|caret-color|accent-color|text-decoration-color|-webkit-text-fill-color)$/, 'text']
];

function kindOf(prop) {
  for (const [pattern, kind] of PROPERTY_KINDS) if (pattern.test(prop)) return kind;
  if (prop.startsWith('--')) {
    if (/shadow/.test(prop)) return 'shadow';
    if (/border|line|stroke|rule/.test(prop)) return 'border';
    if (/color|ink|text|fg/.test(prop)) return 'text';
    return 'bg';
  }
  return null;
}

/** Variáveis de :root com valor literal, para resolver var(--x) antes de remapear. */
function collectRootVars(roots) {
  const vars = new Map();
  for (const css of roots) {
    css.walkRules((rule) => {
      if (rule.selector.trim() !== ':root' || rule.parent.type !== 'root') return;
      rule.walkDecls(/^--/, (decl) => {
        if (!decl.value.includes('var(')) vars.set(decl.prop, decl.value.trim());
      });
    });
  }
  return vars;
}

function resolveVars(value, vars) {
  let result = value;
  for (let i = 0; i < 4 && result.includes('var('); i++) {
    result = result.replace(/var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)/g, (whole, name) => vars.get(name) ?? whole);
  }
  return result;
}

function mapValue(value, kind, vars) {
  const resolved = resolveVars(value, vars);
  const protectedUrls = [];
  const masked = resolved.replace(/url\([^)]*\)/gi, (url) => {
    protectedUrls.push(url);
    return `__URL${protectedUrls.length - 1}__`;
  });
  const out = masked.replace(COLOR_TOKEN, (token) => {
    const parsed = parseColor(token);
    return parsed ? formatColor(remap(parsed, kind)) : token;
  });
  return out.replace(/__URL(\d+)__/g, (_, index) => protectedUrls[Number(index)]);
}

function firstColor(value) {
  const match = value.match(COLOR_TOKEN);
  return match ? parseColor(match[0]) : null;
}

/* ---------- seletores ---------- */

function scopeSelector(selector) {
  const trimmed = selector.trim();
  if (trimmed.startsWith(':root')) return trimmed.replace(/^:root/, SCOPE);
  if (/^html(?![\w-])/.test(trimmed)) return trimmed.replace(/^html/, SCOPE);
  return `${SCOPE} ${trimmed}`;
}

/* ---------- geração ---------- */

const SKIPPED_AT_RULES = new Set(['keyframes', '-webkit-keyframes', 'font-face', 'import', 'charset', 'page']);

function darkDeclarations(rule, vars) {
  const decls = [];
  rule.each((node) => {
    if (node.type !== 'decl') return;
    const kind = kindOf(node.prop);
    if (!kind) return;
    // As variáveis de :root não são redefinidas: cada uso é resolvido na própria regra.
    if (node.prop.startsWith('--') && rule.selector.trim() === ':root') return;
    const mapped = mapValue(node.value, kind, vars);
    decls.push({
      prop: node.prop,
      value: mapped,
      original: resolveVars(node.value, vars),
      important: node.important,
      kind
    });
  });

  // Texto sobre um fundo mantido (acento claro ou escuro): garante contraste legível.
  const bg = decls.find((d) => d.kind === 'bg' && /^background(-color)?$/.test(d.prop));
  const text = decls.find((d) => d.prop === 'color');
  if (bg && text) {
    const bgColor = firstColor(bg.value);
    const textColor = firstColor(text.value);
    const originalText = firstColor(text.original);
    if (
      bgColor &&
      textColor &&
      originalText &&
      bgColor.a > 0.6 &&
      contrast(bgColor, textColor) < 3.5 &&
      contrast(bgColor, originalText) > contrast(bgColor, textColor)
    ) {
      text.value = formatColor(originalText);
    }
  }
  return decls;
}

function emit(container, chain, vars, out) {
  container.each((node) => {
    if (node.type === 'atrule') {
      if (SKIPPED_AT_RULES.has(node.name.toLowerCase())) return;
      if (node.name === 'media' && /\bprint\b/.test(node.params)) return;
      if (node.nodes) emit(node, [...chain, node], vars, out);
      return;
    }
    if (node.type !== 'rule') return;
    const decls = darkDeclarations(node, vars);
    if (!decls.length) return;
    const selectors = node.selectors.map(scopeSelector).join(',');
    let block = `${selectors}{${decls.map((d) => `${d.prop}:${d.value}${d.important ? '!important' : ''}`).join(';')}}`;
    for (let i = chain.length - 1; i >= 0; i--) block = `@${chain[i].name} ${chain[i].params}{${block}}`;
    out.push(block);
  });
}

function build() {
  const parsed = SOURCES.map((file) =>
    postcss.parse(fs.readFileSync(path.join(root, 'src', file), 'utf8'), { from: file })
  );
  const vars = collectRootVars(parsed);
  const out = [];
  parsed.forEach((css) => emit(css, [], vars, out));

  const header = '/* GERADO por scripts/generate-dark-theme.mjs — não edite. Rode `npm run theme:dark`. */\n';
  const base = [
    `${SCOPE}{color-scheme:dark}`,
    `${SCOPE},${SCOPE} body{background:${PAGE};color:${PAGE_TEXT}}`,
    `${SCOPE} ::selection{background:#c5fc14;color:#0f0f0f}`,
    `${SCOPE} img{filter:brightness(.92)}`,
    // A prévia do cupom simula papel térmico: continua clara nos dois temas.
    `${SCOPE} .thermal-receipt{background:#fffdf3;color:#151515}`,
    `${SCOPE} .thermal-receipt *{color:#151515;border-color:#8a8a8a}`,
    `${SCOPE} .agent-face,${SCOPE} .agent-avatar img,${SCOPE} .pdv-product-symbol img,${SCOPE} .logo img{filter:none}`
  ];
  // Os ajustes finais vão por último para prevalecer sobre as regras geradas.
  fs.writeFileSync(OUTPUT, `${header}${out.join('\n')}\n${base.join('\n')}\n`);
  return { rules: out.length, bytes: fs.statSync(OUTPUT).size };
}

const { rules, bytes } = build();
console.log(`dark.generated.css: ${rules} regras, ${(bytes / 1024).toFixed(0)} KB`);
