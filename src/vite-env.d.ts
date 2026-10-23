/// <reference types="vite/client" />

interface Window {
  /** Disponível só dentro do app desktop (desktop/app-preload.cjs). */
  maispedidoDesktop?: {
    avisarTema: (tema: 'light' | 'dark') => void;
    /** Seletor de pasta nativo; '' quando o usuário cancela. */
    escolherPasta?: () => Promise<string>;
  };
}
