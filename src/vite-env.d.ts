/// <reference types="vite/client" />

/** Versão do package.json, definida pelo Vite (vite.config.ts). */
declare const __APP_VERSION__: string;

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
    /** Aviso do Windows de pedido novo; o app só mostra se a janela estiver escondida ou minimizada. */
    avisarPedido?: (titulo: string, texto: string) => void;
    /** Mostra a aba WhatsApp (WhatsApp Web dentro do app). */
    abrirWhatsApp?: () => void;
  };
}
