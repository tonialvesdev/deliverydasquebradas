import { lazy, type ComponentType } from 'react';

const RELOAD_KEY = 'maispedido_chunk_reload';

/** Falha típica de quem tem o sistema aberto durante uma atualização: o arquivo antigo não existe mais no servidor. */
function isChunkLoadError(error: unknown) {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|Failed to fetch|error loading dynamically|ChunkLoadError|Unable to preload CSS/i.test(
    message
  );
}

/**
 * `React.lazy` para componentes exportados por nome: `lazyNamed(() => import('./Tela'), 'Tela')`.
 * Cada tela vira um arquivo baixado só quando é aberta.
 *
 * Se o arquivo não puder ser baixado (versão nova publicada com a tela aberta), recarrega a página
 * uma vez para pegar os arquivos novos. Se mesmo assim falhar (sem internet e sem cópia guardada),
 * o erro segue para o ErrorBoundary, que oferece "Recarregar o sistema".
 */
export function lazyNamed<K extends string, T extends ComponentType<any>>(load: () => Promise<Record<K, T>>, name: K) {
  return lazy(async () => {
    try {
      const module = await load();
      try {
        window.sessionStorage.removeItem(RELOAD_KEY);
      } catch {
        /* sem sessionStorage: segue */
      }
      return { default: module[name] };
    } catch (error) {
      if (isChunkLoadError(error) && navigator.onLine) {
        let jaRecarregou = true;
        try {
          jaRecarregou = window.sessionStorage.getItem(RELOAD_KEY) === '1';
          if (!jaRecarregou) window.sessionStorage.setItem(RELOAD_KEY, '1');
        } catch {
          /* sem sessionStorage: não arrisca um laço de recarregamentos */
        }
        if (!jaRecarregou) {
          window.location.reload();
          // Mantém o Suspense mostrando o carregamento até a página recarregar.
          return new Promise<never>(() => undefined);
        }
      }
      throw error;
    }
  });
}
