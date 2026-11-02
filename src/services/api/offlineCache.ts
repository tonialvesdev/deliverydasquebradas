/**
 * Última resposta boa de cada leitura da API (GET), para o painel abrir e o PDV seguir
 * funcionando quando a conexão com o servidor cai. Só é usada quando a rede falha: com
 * conexão, a resposta sempre vem do servidor. Fica na Cache API do navegador (sem o
 * limite de 5 MB do localStorage) e é separada por usuário; sair da conta apaga tudo.
 */

const PREFIX = 'maispedido-api:';

const available = () => typeof window !== 'undefined' && 'caches' in window;
const cacheName = (userId: string) => `${PREFIX}${userId}`;
const keyFor = (url: string) => new URL(url, window.location.origin).toString();

export async function saveOfflineResponse(userId: string, url: string, body: unknown) {
  if (!available() || !userId) return;
  try {
    const cache = await caches.open(cacheName(userId));
    await cache.put(
      keyFor(url),
      new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json', 'x-saved-at': new Date().toISOString() }
      })
    );
  } catch {
    // Cota cheia ou armazenamento bloqueado: segue sem a cópia.
  }
}

export async function readOfflineResponse<T>(userId: string, url: string): Promise<T | undefined> {
  if (!available() || !userId) return undefined;
  try {
    const cache = await caches.open(cacheName(userId));
    const response = await cache.match(keyFor(url));
    return response ? ((await response.json()) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Apaga as cópias de todos os usuários (saída da conta, sessão expirada). */
export async function clearOfflineResponses() {
  if (!available()) return;
  try {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(PREFIX)).map((name) => caches.delete(name)));
  } catch {
    // Nada a apagar.
  }
}
