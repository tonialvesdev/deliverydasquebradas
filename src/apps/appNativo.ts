import './app-nativo.css';
/**
 * Apps Android do DDQ com as telas DENTRO do .apk (Capacitor servindo o pacote em https://app.ddq).
 *
 * - As telas vêm do próprio app; os dados (API, fotos, downloads) continuam no servidor: os caminhos "/api/…" e
 *   "/downloads/…" viram o endereço completo do servidor (fetch, EventSource, <img>, <a>).
 * - Toque de app: tela de abertura até a primeira tela pintar, barra do topo na cor do app, botão voltar do Android
 *   (fecha a janela aberta, volta uma tela, sai no início) e classe `app-nativo` no <html> (sem seleção de texto,
 *   realce do toque nem "esticar" da rolagem).
 * - Telas novas por trás: confere /downloads/<app>/telas.json, baixa o pacote novo (plugin Capgo, modo manual, sem
 *   falar com servidor de terceiros) e troca na próxima vez que o app abrir.
 *
 * Fora do app (site no navegador), nada disto roda.
 */

export const SERVIDOR = String(
  import.meta.env.VITE_PUBLIC_APP_URL || 'https://deliverydasquebradas.maispedidoai.tech'
).replace(/\/$/, '');
export const HOST_DO_APP = 'app.ddq';
export const noAppNativo = typeof window !== 'undefined' && window.location.hostname === HOST_DO_APP;

type Plugin = Record<string, ((...args: never[]) => Promise<unknown>) | undefined> & {
  addListener?: (evento: string, ouvinte: (dados: never) => void) => unknown;
};
type CapacitorGlobal = { Plugins?: Record<string, Plugin | undefined>; isNativePlatform?: () => boolean };
const plugin = (nome: string) =>
  (window as Window & { Capacitor?: CapacitorGlobal }).Capacitor?.Plugins?.[nome] as Plugin | undefined;

const CAMINHO_DO_SERVIDOR = /^\/(api|downloads)\//;
const noServidor = (url: string) => (CAMINHO_DO_SERVIDOR.test(url) ? `${SERVIDOR}${url}` : url);

function apontarParaOServidor() {
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (entrada: RequestInfo | URL, opcoes?: RequestInit) => {
    if (typeof entrada === 'string') return fetchOriginal(noServidor(entrada), opcoes);
    if (entrada instanceof URL && entrada.host === HOST_DO_APP && CAMINHO_DO_SERVIDOR.test(entrada.pathname))
      return fetchOriginal(`${SERVIDOR}${entrada.pathname}${entrada.search}`, opcoes);
    if (entrada instanceof Request) {
      const url = new URL(entrada.url);
      if (url.host === HOST_DO_APP && CAMINHO_DO_SERVIDOR.test(url.pathname))
        return fetchOriginal(new Request(`${SERVIDOR}${url.pathname}${url.search}`, entrada), opcoes);
    }
    return fetchOriginal(entrada, opcoes);
  };

  const EventSourceOriginal = window.EventSource;
  if (EventSourceOriginal) {
    window.EventSource = class extends EventSourceOriginal {
      constructor(url: string | URL, opcoes?: EventSourceInit) {
        super(typeof url === 'string' ? noServidor(url) : url, opcoes);
      }
    } as typeof EventSource;
  }

  // Fotos e links vindos da API ("/api/storefront/public/…/imagem/…", "/downloads/…apk").
  const corrigir = (el: Element) => {
    for (const atributo of ['src', 'href'] as const) {
      const valor = el.getAttribute(atributo);
      if (valor && CAMINHO_DO_SERVIDOR.test(valor)) el.setAttribute(atributo, noServidor(valor));
    }
  };
  const observar = new MutationObserver((mudancas) => {
    for (const mudanca of mudancas) {
      if (mudanca.type === 'attributes') corrigir(mudanca.target as Element);
      else
        mudanca.addedNodes.forEach((no) => {
          if (!(no instanceof Element)) return;
          corrigir(no);
          no.querySelectorAll('img[src^="/"], a[href^="/"], source[src^="/"]').forEach(corrigir);
        });
    }
  });
  observar.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src', 'href']
  });
}

/** Botão voltar do Android: fecha a janela aberta, volta uma tela ou, na tela inicial, sai do app. */
function botaoVoltar(telaInicial: () => boolean) {
  plugin('App')?.addListener?.('backButton', () => {
    const janela = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).pop();
    if (janela) return janela.close();
    const fechar = document.querySelector<HTMLButtonElement>(
      '[role="dialog"] button[aria-label^="Fechar"], [role="dialog"] button[aria-label^="Voltar"]'
    );
    if (fechar) return fechar.click();
    if (!telaInicial() && window.history.length > 1) return window.history.back();
    void plugin('App')?.exitApp?.();
  });
}

/** Telas novas por trás: baixa o pacote publicado e troca na próxima abertura. */
async function atualizarTelas(app: 'cliente' | 'entregador') {
  const atualizador = plugin('CapacitorUpdater');
  if (!atualizador) return;
  // Sem este aviso, o plugin acha que o pacote novo quebrou e volta para o anterior.
  await atualizador.notifyAppReady?.().catch(() => undefined);
  try {
    const resposta = await window.fetch(`/downloads/${app}/telas.json`, { cache: 'no-store' });
    if (!resposta.ok) return;
    const publicada = (await resposta.json()) as { versao?: string; arquivo?: string; checksum?: string };
    if (!publicada.versao || !publicada.arquivo) return;
    const atual = (await atualizador.current?.()) as { bundle?: { version?: string } } | undefined;
    if (atual?.bundle?.version === publicada.versao || __TELAS_VERSAO__ === publicada.versao) return;
    const baixado = (await (atualizador.download as (o: object) => Promise<{ id: string }>)({
      url: `${SERVIDOR}${publicada.arquivo}`,
      version: publicada.versao,
      ...(publicada.checksum ? { checksum: publicada.checksum } : {})
    })) as { id: string };
    // Troca quando o app for para segundo plano ou abrir de novo (não interrompe quem está usando).
    await (atualizador.next as (o: object) => Promise<unknown>)({ id: baixado.id });
  } catch {
    /* sem internet ou pacote com problema: fica com as telas atuais */
  }
}

/** Liga o modo app. Chame antes de montar o React. */
export function iniciarAppNativo(app: 'cliente' | 'entregador', telaInicial: () => boolean) {
  if (!noAppNativo) return;
  document.documentElement.classList.add('app-nativo');
  apontarParaOServidor();
  botaoVoltar(telaInicial);
  void plugin('StatusBar')
    ?.setBackgroundColor?.({ color: '#17130e' } as never)
    ?.catch(() => undefined);
  void plugin('StatusBar')
    ?.setStyle?.({ style: 'DARK' } as never)
    ?.catch(() => undefined);
  // A tela de abertura (logo) fica até a primeira tela do app pintar: sem flash branco.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => void plugin('SplashScreen')?.hide?.({ fadeOutDuration: 200 } as never))
  );
  window.setTimeout(() => void atualizarTelas(app), 4000);
}

/** Vibraçãozinha de confirmação (adicionar à sacola, aceitar corrida). Fora do app, não faz nada. */
export function vibrar() {
  if (!noAppNativo) return;
  void plugin('Haptics')
    ?.impact?.({ style: 'LIGHT' } as never)
    ?.catch(() => undefined);
}
