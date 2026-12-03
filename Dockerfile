# syntax=docker/dockerfile:1

# Imagem do Delivery das Quebradas (interface + API num processo só).
# Guia de uso: docs/DOCKER.md
#
# Três etapas: a primeira compila, a segunda instala só as dependências de produção e a terceira
# leva o que roda. O servidor é um arquivo único (dist-server/index.cjs) e o banco SQLite vem
# embutido no Node. Só o WhatsApp Web (biblioteca "baileys", com arquivos WebAssembly) é carregado
# de node_modules; a imagem final não tem compilador, ferramentas de desenvolvimento nem os fontes.

# Mesma versão principal do Node usada nos testes automáticos (.github/workflows/ci.yml).
ARG NODE_VERSION=22.23

# ---------- Etapa 1: compilação ----------
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app

# O Electron só serve para empacotar o app desktop: o binário dele não é baixado aqui.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm_config_fund=false \
    npm_config_audit=false \
    npm_config_update_notifier=false

# Dependências numa camada própria: só são reinstaladas quando o package-lock muda.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

COPY . .

# Dados públicos que entram na interface na hora da compilação (endereço do sistema e dados da
# empresa nos Termos de uso). Mudou algum deles? Reconstrua a imagem. Nenhum é segredo.
ARG VITE_PUBLIC_APP_URL=""
ARG VITE_EMPRESA_MARCA="Delivery das Quebradas"
ARG VITE_EMPRESA_RAZAO_SOCIAL=""
ARG VITE_EMPRESA_CNPJ=""
ARG VITE_EMPRESA_CIDADE=""
ARG VITE_SUPORTE_EMAIL=""
ARG VITE_SUPORTE_WHATSAPP=""
ARG VITE_VENDAS_WHATSAPP=""
ARG VITE_DOCUMENTOS_VERSAO=""
ENV VITE_PUBLIC_APP_URL=$VITE_PUBLIC_APP_URL \
    VITE_EMPRESA_MARCA=$VITE_EMPRESA_MARCA \
    VITE_EMPRESA_RAZAO_SOCIAL=$VITE_EMPRESA_RAZAO_SOCIAL \
    VITE_EMPRESA_CNPJ=$VITE_EMPRESA_CNPJ \
    VITE_EMPRESA_CIDADE=$VITE_EMPRESA_CIDADE \
    VITE_SUPORTE_EMAIL=$VITE_SUPORTE_EMAIL \
    VITE_SUPORTE_WHATSAPP=$VITE_SUPORTE_WHATSAPP \
    VITE_VENDAS_WHATSAPP=$VITE_VENDAS_WHATSAPP \
    VITE_DOCUMENTOS_VERSAO=$VITE_DOCUMENTOS_VERSAO

RUN npm run build && npm run build:server

# ---------- Etapa 2: dependências de produção ----------
# Versões travadas pelo package-lock. Sem scripts de instalação: nenhum pacote roda código ao instalar.
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    npm_config_fund=false \
    npm_config_audit=false \
    npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts

# ---------- Etapa 3: execução ----------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime

# Versão mostrada em /api/health e nos registros de erro.
ARG DELIVERYDQ_RELEASE=""

# DELIVERYDQ_SESSION_SECRET_FILE: sem SESSION_SECRET, o segredo de sessão é guardado no volume de
# dados, e não na imagem. DELIVERYDQ_ENV_FILE aponta para um arquivo que não existe: nenhum .env
# vive dentro da imagem, a configuração vem do ambiente do contêiner.
ENV NODE_ENV=production \
    PORT=3001 \
    DELIVERYDQ_RELEASE=$DELIVERYDQ_RELEASE \
    DELIVERYDQ_WEB_DIR=/app/dist \
    DELIVERYDQ_DATA_DIR=/data \
    DELIVERYDQ_DOWNLOADS_DIR=/downloads \
    DELIVERYDQ_SESSION_SECRET_FILE=/data/.session-secret \
    DELIVERYDQ_ENV_FILE=/app/.env.ausente

WORKDIR /app

# Pastas de dados com o dono certo antes de virar volume: o processo roda como o usuário "node"
# (sem privilégio), que já existe na imagem oficial.
RUN mkdir -p /data /downloads/desktop && chown -R node:node /data /downloads

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-server/index.cjs /app/dist-server/migrar-postgres.cjs /app/dist-server/criar-conta.cjs /app/dist-server/link-senha.cjs ./dist-server/
# Só o arquivo da conta de demonstração (sem dados de cliente). Ela só é criada com HABILITAR_DEMO=1.
COPY --from=build --chown=node:node /app/data/demo-account.json ./data/demo-account.json

USER node
EXPOSE 3001
VOLUME ["/data", "/downloads"]

# O servidor responde em /api/health assim que o banco está pronto.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist-server/index.cjs"]
