/**
 * Sons e voz do app do entregador. Os sons são arquivos nossos (scripts/gerar-sons.mjs); a voz é a do motor de
 * fala do Android no app (Serviços de fala do Google) e a do navegador fora dele. O entregador pode desligar a voz
 * e os sons em Conta.
 */

export type NomeDoSom = 'oferta' | 'moedas' | 'mensagem' | 'online' | 'offline';
type Preferencias = { voz: boolean; sons: boolean };

const CHAVE = 'ddq_som_voz';
export function lerPreferencias(): Preferencias {
  try {
    return {
      voz: true,
      sons: true,
      ...(JSON.parse(window.localStorage.getItem(CHAVE) ?? '{}') as Partial<Preferencias>)
    };
  } catch {
    return { voz: true, sons: true };
  }
}
export function salvarPreferencias(preferencias: Preferencias) {
  try {
    window.localStorage.setItem(CHAVE, JSON.stringify(preferencias));
  } catch {
    /* sem armazenamento: vale só nesta abertura */
  }
}

export function tocar(nome: NomeDoSom) {
  if (!lerPreferencias().sons) return;
  try {
    void new Audio(`/sons/${nome}.wav`).play().catch(() => undefined);
  } catch {
    /* aparelho sem áudio */
  }
}

/**
 * Som da oferta em repetição até `fim` (hora local em ms). Nos últimos 5 s fica mais rápido. Devolve a função que
 * para o som (aceitou, recusou ou a tela fechou). A vibração acompanha o começo.
 */
export function ofertaEmRepeticao(fim: number) {
  try {
    navigator.vibrate?.([400, 200, 400, 200, 400]);
  } catch {
    /* sem vibração */
  }
  if (!lerPreferencias().sons) return () => undefined;
  const audio = new Audio('/sons/oferta.wav');
  audio.loop = true;
  void audio.play().catch(() => undefined);
  const relogio = window.setInterval(() => {
    const resta = fim - Date.now();
    if (resta <= 0) parar();
    else if (resta < 5000) audio.playbackRate = 1.35;
  }, 250);
  function parar() {
    window.clearInterval(relogio);
    audio.pause();
    audio.src = '';
  }
  return parar;
}

type PluginDeVoz = { falar: (dados: { texto: string }) => Promise<{ falou: boolean }> };

/** Voz feminina em português: a do Android no app; no navegador, a melhor voz pt-BR disponível. */
export async function falar(texto: string) {
  if (!lerPreferencias().voz) return;
  const capacitor = (
    window as Window & { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Voz?: PluginDeVoz } } }
  ).Capacitor;
  const nativa = capacitor?.isNativePlatform?.() ? capacitor.Plugins?.Voz : undefined;
  if (nativa && typeof nativa.falar === 'function') {
    const resposta = await nativa.falar({ texto }).catch(() => ({ falou: false }));
    if (resposta.falou) return;
  }
  if (!('speechSynthesis' in window)) return;
  const vozes = window.speechSynthesis.getVoices().filter((voz) => /pt[-_]BR/i.test(voz.lang));
  const voz =
    vozes.find((item) => /google|francisca|luciana|thalita|vit[oó]ria|maria|female|feminin/i.test(item.name)) ??
    vozes[0];
  const fala = new SpeechSynthesisUtterance(texto);
  fala.lang = 'pt-BR';
  if (voz) fala.voice = voz;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(fala);
}
