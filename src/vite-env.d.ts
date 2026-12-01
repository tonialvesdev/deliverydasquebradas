/// <reference types="vite/client" />

/** Versão do package.json, definida pelo Vite (vite.config.ts). */
declare const __APP_VERSION__: string;

interface Window {
  /** Abertura do sistema (index.html): avisa que o painel ou o login está pronto, e a comanda é destacada. */
  deliverydqAbertura?: { pronto: (destino?: 'painel' | 'login') => void };
  /** Disponível só dentro do app desktop (desktop/app-preload.cjs). */
  deliverydqDesktop?: {
    avisarTema: (tema: 'light' | 'dark') => void;
    /** Seletor de pasta nativo; '' quando o usuário cancela. */
    escolherPasta?: () => Promise<string>;
    /** Impressoras instaladas no computador. */
    listarImpressoras?: () => Promise<{ name: string; displayName: string }[]>;
    /** Imprime o HTML direto na impressora, sem a janela de impressão. */
    imprimir?: (html: string, deviceName?: string) => Promise<{ ok: boolean; message?: string }>;
    /** "Verificar impressora": impressoras do Windows, portas COM (com a marca) e térmicas USB sem driver. */
    verificarImpressora?: () => Promise<{
      /** paper: bobina pelo papel do driver do Windows (58 ou 80 mm); null/ausente quando não dá para saber (app até 0.4.20). */
      printers: { name: string; displayName: string; paper?: 58 | 80 | null }[];
      ports: { port: string; name: string; usb: boolean; brand: string; broken?: boolean }[];
      usbWithoutPort: { name: string; brand: string; missingDriver: boolean }[];
      /** Portas USB de impressora (USB001…) e se já têm fila no Windows. */
      usbPrinterPorts?: { port: string; description: string; used: boolean }[];
      /** Impressoras de rede (cabo ou Wi-Fi) que responderam na porta 9100. */
      networkPrinters?: { host: string; port: number }[];
    }>;
    /** Instala a impressora USB com o driver genérico do Windows (pede confirmação de administrador). */
    instalarImpressora?: (porta: string) => Promise<{ ok: boolean; printer?: string; message?: string }>;
    /** Desenha a comanda como imagem e manda direto para a porta da impressora, com corte e gaveta. */
    imprimirNaPorta?: (pedido: {
      html: string;
      port: string;
      widthDots: number;
      cut: 'esc-i' | 'gs-v-0' | 'gs-v-1' | 'gs-v-66' | 'esc-m' | 'none';
      drawer: 'disabled' | 'pin2' | 'pin5';
      extraLines: number;
      /** Modo de compatibilidade (ESC *): só o app 0.4.15 em diante; os anteriores ignoram e usam o padrão. */
      modo?: 'gs-v-0' | 'esc-star';
    }) => Promise<{ ok: boolean; message?: string; port?: string }>;
    /** O que a impressão do app instalado sabe fazer além do básico (ex.: 'compatibilidade'). */
    recursosImpressao?: string[];
    /** Aviso do Windows de pedido novo; o app só mostra se a janela estiver escondida ou minimizada. */
    avisarPedido?: (titulo: string, texto: string) => void;
    /** Mostra a aba WhatsApp (WhatsApp Web dentro do app). */
    abrirWhatsApp?: () => void;
    /** "Verificar atualizações": o app mostra a resposta (versão nova, já atualizado ou erro). */
    verificarAtualizacoes?: () => Promise<{ status: string; version?: string; current?: string }>;
    /** Versão do app desktop instalado. */
    versao?: () => Promise<string>;
    /** Andamento da atualização do app (comanda da atualização). Só no app 0.4.16 em diante. */
    atualizacao?: {
      estado: () => Promise<import('./components/AtualizacaoDesktop').EstadoAtualizacao | null>;
      aoMudar: (callback: (estado: import('./components/AtualizacaoDesktop').EstadoAtualizacao) => void) => () => void;
    };
    /** Painel ao lado do WhatsApp (só na página /painel-whatsapp dentro do app). */
    painelWhatsApp?: {
      conversaAtual: () => Promise<string>;
      estado: () => Promise<{ aberto: boolean }>;
      alternar: (aberto?: boolean) => Promise<{ aberto: boolean }>;
      abrirNoSistema: (caminho: string) => void;
      aoMudarConversa: (callback: (nome: string) => void) => () => void;
      aoDigitar: (callback: (nome: string) => void) => () => void;
    };
  };
}
