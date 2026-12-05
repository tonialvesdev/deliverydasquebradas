import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const MAP_PACKAGES = /[\\/]node_modules[\\/](leaflet|react-leaflet|@react-leaflet)[\\/]/;
// Mapa vetorial (só o app do entregador): pacote próprio para não pesar nos outros mapas.
const MAPLIBRE_PACKAGES = /[\\/]node_modules[\\/](maplibre-gl|@maplibre)[\\/]/;
const QRCODE_PACKAGES = /[\\/]node_modules[\\/](qrcode|pngjs|dijkstrajs)[\\/]/;

/**
 * Gera o dist/sw.js (modelo em scripts/sw-template.js) com a lista de arquivos do build,
 * para o sistema abrir sem internet. Só existe no build: no `npm run dev` não há service worker.
 */
function offlineServiceWorker(): Plugin {
  return {
    name: 'deliverydq-offline-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((file) => /\.(js|css|woff2?)$/.test(file))
        .sort()
        .map((file) => `/${file}`);
      const hash = createHash('sha1').update(files.join('|')).digest('hex').slice(0, 10);
      const template = readFileSync(new URL('./scripts/sw-template.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', `${version}-${hash}`).replace('__PRECACHE__', JSON.stringify(files))
      });
    }
  };
}

/**
 * No `npm run dev`, os apps separados abrem pelos mesmos endereços do servidor: /central e /entregador entregam a
 * página de cada um (o link do motoboy de loja, /entregador/<código longo>, continua no app principal).
 */
function appsSeparados(): Plugin {
  return {
    name: 'deliverydq-apps-separados',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const caminho = (req.url ?? '').split('?')[0];
        if (/^\/central(\/|$)/.test(caminho)) req.url = '/central.html';
        else if (/^\/entregador(\/|$)/.test(caminho) && !/^\/entregador\/[A-Za-z0-9_-]{20,64}\/?$/.test(caminho))
          req.url = '/entregador.html';
        next();
      });
    }
  };
}

// xfwd: a API sabe o endereço real de quem acessa pelo Vite (ex.: celular na rede), e não só "localhost".
// __APP_VERSION__: versão que acompanha os registros de erro, para saber em qual versão o problema apareceu.
export default defineConfig({
  plugins: [react(), offlineServiceWorker(), appsSeparados()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
    // Pacote de telas dos apps Android (scripts/telas-app.mjs): o app sabe qual versão de telas leva dentro.
    __TELAS_VERSAO__: JSON.stringify(process.env.DDQ_TELAS_VERSAO ?? '')
  },
  build: {
    rolldownOptions: {
      // Pacotes: o sistema da loja (index), a Central DDQ (equipe), o app do entregador da rede e o app do cliente.
      // Cada página baixa só o que é dela.
      input: {
        main: 'index.html',
        central: 'central.html',
        entregador: 'entregador.html',
        // App do cliente (marketplace, loja e acompanhamento) no pacote de telas do app Android.
        cliente: 'cliente.html'
      },
      output: {
        // Bibliotecas de terceiros em arquivos próprios: mudam raramente (o navegador reaproveita a cópia entre
        // versões do sistema) e o mapa e o QR Code só são baixados por quem abre uma tela que os usa.
        //
        // A prioridade importa: um grupo leva junto as dependências do que captura. Sem ela, o grupo do mapa
        // (o react-leaflet depende do React) ficava com o React e o React DOM, e o Leaflet inteiro era baixado
        // em todas as páginas, inclusive no cardápio público. O grupo do React escolhe primeiro.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: (id) =>
                id.includes('node_modules') &&
                !MAP_PACKAGES.test(id) &&
                !MAPLIBRE_PACKAGES.test(id) &&
                !QRCODE_PACKAGES.test(id),
              priority: 30
            },
            { name: 'vendor-maplibre', test: MAPLIBRE_PACKAGES, priority: 19 },
            { name: 'vendor-mapa', test: MAP_PACKAGES, priority: 20 },
            { name: 'vendor-qrcode', test: QRCODE_PACKAGES, priority: 20 }
          ]
        }
      }
    }
  },
  server: { host: '0.0.0.0', port: 5173, proxy: { '/api': { target: 'http://localhost:3001', xfwd: true } } }
});
