import { useEffect } from 'react';

/**
 * No marketplace (/pedir) a aba e o "adicionar à tela de início" usam a logo do carrinho do app do cliente. Ao sair da
 * página, volta o ícone de antes.
 */
export function useIconeDoCliente() {
  useEffect(() => {
    const trocas: Array<() => void> = [];

    const trocar = (seletor: string, rel: string, href: string) => {
      const existentes = Array.from(document.head.querySelectorAll<HTMLLinkElement>(seletor));
      existentes.forEach((link) => link.remove());
      const novo = document.createElement('link');
      novo.rel = rel;
      novo.href = href;
      if (rel === 'icon') novo.type = 'image/png';
      document.head.appendChild(novo);
      trocas.push(() => {
        novo.remove();
        existentes.forEach((link) => document.head.appendChild(link));
      });
    };

    trocar('link[rel="icon"]', 'icon', '/cliente-48.png?v=2');
    trocar('link[rel="apple-touch-icon"]', 'apple-touch-icon', '/cliente-apple.png?v=2');
    trocar('link[rel="manifest"]', 'manifest', '/cliente.webmanifest?v=2');

    return () => trocas.reverse().forEach((desfazer) => desfazer());
  }, []);
}
