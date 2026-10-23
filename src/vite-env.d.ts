/// <reference types="vite/client" />

interface Window {
  /** Disponível só dentro do app desktop (desktop/app-preload.cjs). */
  maispedidoDesktop?: {
    avisarTema: (tema: 'light' | 'dark') => void;
    /** Seletor de pasta nativo; '' quando o usuário cancela. */
    escolherPasta?: () => Promise<string>;
    /** Impressoras instaladas no computador. */
    listarImpressoras?: () => Promise<{ name: string; displayName: string }[]>;
    /** Imprime o HTML direto na impressora, sem a janela de impressão. */
    imprimir?: (html: string, deviceName?: string) => Promise<{ ok: boolean; message?: string }>;
  };
}
