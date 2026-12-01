# Delivery das Quebradas em Docker

Guia para rodar o Delivery das Quebradas em contêineres, do teste no seu computador até o servidor de produção.
Não é preciso conhecer Docker a fundo: cada comando abaixo diz o que faz.

> **Situação da validação.** Os arquivos de Docker deste repositório foram escritos e revisados, e o
> que a imagem executa foi conferido sem Docker (o servidor sobe só com os arquivos que a imagem leva,
> responde em `/api/health`, cria conta, mantém os dados e a sessão depois de reiniciar e faz a cópia
> diária). Em 12/11/2026, a imagem foi construída e o ambiente local (`compose.yaml` com
> `compose.override.yaml`) subiu com Docker 29.9: contêiner saudável, `/api/health` e a página inicial
> respondendo. Em 20/11/2026, a produção (`compose.prod.yaml`) subiu numa VPS com Ubuntu 26.04.1 LTS,
> Docker 29.10 e Compose 5.8: certificado HTTPS emitido pelo Let's Encrypt em segundos, `app` saudável,
> `/api/health` respondendo, http redirecionando para https, compressão `zstd` nos arquivos, contêiner
> como `node` e com `/app` somente leitura, banco mantido depois de `restart` e de `down`/`up`, e sem
> a conta de demonstração. Os passos 3 e 9 do roteiro (pedido de teste e Postgres) não foram feitos.
> **O Postgres ainda não foi executado.** Repita a seção [Conferir depois de subir](#conferir-depois-de-subir)
> num servidor novo.
>
> No computador de desenvolvimento, suba o teste com `PORTA_LOCAL=3002`: a porta 3001 é a mesma do
> servidor aberto pelo launcher, e o contêiner tomaria o lugar dele com um banco vazio.

## O que sobe

| Serviço | Imagem | Para que serve | Quando existe |
| --- | --- | --- | --- |
| `app` | construída aqui (`Dockerfile`, base `node:22.23-bookworm-slim`) | Interface e API do Delivery das Quebradas, num processo só | Sempre |
| `proxy` | `caddy:2.11-alpine` | HTTPS automático, compressão e redirecionamento de http para https | Produção (`compose.prod.yaml`) |
| `db` | `postgres:17-alpine` | Banco Postgres no lugar do SQLite | Só se você escolher (`compose.postgres.yaml`) |

Sem o arquivo do Postgres, o banco é o **SQLite embutido no Node**, guardado num volume. Não há outro
serviço: as filas (automações, atendente de IA, impressão) rodam dentro do `app`.

Arquivos:

- `Dockerfile`: como a imagem é construída (duas etapas; a final não tem `node_modules` nem os fontes).
- `compose.yaml`: o que é comum a todos os ambientes. Sozinho, não publica nenhuma porta.
- `compose.override.yaml`: teste neste computador, em `http://localhost:3001`.
- `compose.prod.yaml`: produção, com o proxy e HTTPS.
- `compose.postgres.yaml`: opcional, troca o SQLite pelo Postgres.
- `docker/Caddyfile`: configuração do proxy.

## 1. Instalar o Docker

**No servidor (Linux, recomendado: Ubuntu 26.04 LTS; 24.04 e 22.04 também servem):**

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # para usar o docker sem sudo; saia e entre de novo na sessão
docker --version
docker compose version          # precisa ser 2.24 ou mais novo
```

**No Windows (para testar):** instale o [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/).
Ele pede o WSL 2 (o instalador orienta) e uma reinicialização. Confira com `docker --version` no PowerShell.
O Docker Desktop é gratuito para uso pessoal e para empresas pequenas; leia os termos na instalação.

**No macOS:** Docker Desktop ou OrbStack.

## 2. Testar neste computador

Na pasta do projeto:

```bash
cp .env.example .env            # no PowerShell: Copy-Item .env.example .env
docker compose up -d --build
```

- `--build` constrói a imagem (alguns minutos na primeira vez).
- `-d` deixa rodando em segundo plano.

Abra `http://localhost:3001` e crie uma conta em **Criar conta**. Só este computador acessa: a porta fica
presa ao endereço `127.0.0.1`. Para usar a conta de demonstração nesse teste, coloque `HABILITAR_DEMO=1`
no `.env` e suba de novo (`demo@deliverydq.ai` / `deliverydq2026`). Nunca faça isso num servidor público. Em
produção o `compose.prod.yaml` já impede: ele força `HABILITAR_DEMO` vazio e a conta não é criada.

Para desenvolver (editar o código e ver a mudança na hora), o Docker não é necessário: continue com
`npm run dev`.

## 3. Colocar em produção

Você precisa de um servidor Linux com as portas **80** e **443** abertas e de um domínio apontando
para ele (registro `A` com o IP do servidor).

```bash
git clone <repositório> deliverydq && cd deliverydq
cp .env.example .env
nano .env
```

Preencha no `.env`:

| Variável | O que colocar |
| --- | --- |
| `DOMINIO` | o endereço do sistema, sem `https://` (ex.: `app.seudominio.com.br`) |
| `SESSION_SECRET` | resultado de `openssl rand -hex 32` |
| `VITE_PUBLIC_APP_URL` | o mesmo endereço, com `https://` |
| `VITE_EMPRESA_*` e `VITE_SUPORTE_*` | dados da empresa (aparecem nos Termos de uso e na Política de privacidade) |
| `ADMIN_EMAILS` | deixe em branco na primeira subida (veja `docs/PUBLICAR-NO-SERVIDOR.md`, passo 4) |
| `COBRAR_PLANOS` | `1` para cobrar os planos |
| `COMPOSE_FILE` | `compose.yaml:compose.prod.yaml`, para não repetir os `-f` em todo comando |

Não é preciso preencher `PORT`, `NODE_ENV`, `DELIVERYDQ_DATA_DIR`, `DELIVERYDQ_WEB_DIR`,
`DELIVERYDQ_DOWNLOADS_DIR`, `PUBLIC_APP_URL` nem `TRUST_PROXY`: no Docker esses valores são definidos
pelos arquivos `compose` e o que estiver no `.env` é ignorado. As demais variáveis (WhatsApp, Meta,
Mercado Pago, IAs, iFood, e-mail) funcionam como descrito em `docs/PUBLICAR-NO-SERVIDOR.md`.

Suba:

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
# ou, com COMPOSE_FILE no .env:
docker compose up -d --build
```

O certificado HTTPS é emitido na primeira subida (leva alguns segundos). O sistema nasce sem nenhuma
conta, nem a de demonstração, e com o cadastro fechado (`CADASTRO_ABERTO` vale `0` em produção): quem
cria as contas dos clientes é o administrador, em `/admin`. A primeira conta, a sua, sai pelo terminal:

```bash
docker compose exec deliverydq node dist-server/criar-conta.cjs voce@email.com "Seu nome" "Sua empresa"
```

O comando mostra uma senha provisória uma única vez. Coloque o mesmo e-mail em `ADMIN_EMAILS` no `.env`,
rode `docker compose up -d` e entre: a conta já é administradora. Troque a senha em Conta → Minha conta.
Depois siga o "Antes de abrir para clientes" de `docs/PUBLICAR-NO-SERVIDOR.md`.

**Login com o Google (opcional).** Crie um "ID do cliente OAuth" do tipo *Aplicativo da Web* no Google
Cloud (APIs e serviços → Credenciais), com o endereço do sistema (`https://SEU_DOMINIO`) em "Origens
JavaScript autorizadas", e coloque o ID em `GOOGLE_CLIENT_ID` no `.env`. O botão aparece na tela de login
do navegador (no app instalado o Google não permite) e só entra quem já tem conta com o mesmo e-mail e
está com a assinatura em dia (plano ativo e dentro da validade).

**WhatsApp pelo QR Code ou pelo número.** Na tela WhatsApp, a loja escolhe entre ler um QR Code, digitar
um código no celular (como no WhatsApp Web) ou a API oficial da Meta. As duas primeiras não precisam de
configuração no servidor. A sessão de cada loja fica no volume de dados (`/data/whatsapp-web/`) e volta
sozinha quando o contêiner reinicia. Ela não entra na cópia de segurança diária: num servidor novo, cada
loja conecta de novo pelo QR Code. É uma conexão não oficial: o WhatsApp pode bloquear números que enviam
muitas mensagens, por isso os envios saem um de cada vez, com alguns segundos entre eles.

As variáveis `VITE_*` entram na interface **na construção da imagem**. Mudou alguma? Rode de novo com `--build`.

## 4. Comandos do dia a dia

Com `COMPOSE_FILE` definido no `.env`, os comandos são os mesmos no teste e na produção.

| Para | Comando |
| --- | --- |
| Ver o que está rodando e a saúde de cada serviço | `docker compose ps` |
| Parar (os dados ficam guardados) | `docker compose stop` |
| Iniciar de novo | `docker compose start` |
| Parar e remover os contêineres (os volumes e os dados continuam) | `docker compose down` |
| Ver os registros ao vivo | `docker compose logs -f deliverydq` |
| Ver as últimas 200 linhas | `docker compose logs --tail 200 deliverydq` |
| Registros de antes da última atualização (produção) | `journalctl -t deliverydq-app --since "2 days ago"`: em produção o sistema escreve no diário do servidor (journald), que guarda os registros mesmo quando o contêiner é recriado |
| Ver os registros do proxy | `docker compose logs -f proxy` |
| Reiniciar só o sistema | `docker compose restart deliverydq` |
| Conferir a saúde por fora | `curl https://SEU_DOMINIO/api/health` |
| Abrir um terminal dentro do contêiner | `docker compose exec deliverydq sh` |

**Nunca rode `docker compose down -v` em produção:** o `-v` apaga os volumes, ou seja, o banco de dados.

## 5. Atualizar

```bash
# 1. Cópia de segurança antes (seção 7)
# 2. Código novo
git pull
# 3. Reconstrói a imagem e troca o contêiner
docker compose up -d --build
# 4. Confere
docker compose ps
docker compose logs --tail 50 deliverydq
```

A troca leva poucos segundos. O banco fica no volume e não é tocado pela atualização. Para voltar à
versão anterior: `git checkout <versão anterior>` e `docker compose up -d --build`.

Para liberar espaço das imagens antigas: `docker image prune -f`.

## 6. Reconstruir do zero

Quando algo ficou estranho depois de uma atualização:

```bash
docker compose build --no-cache deliverydq
docker compose up -d --force-recreate
```

Isso refaz a imagem e os contêineres. Os volumes (dados) não são apagados.

## 7. Banco de dados, cópias de segurança e restauração

### Onde ficam os dados

| Volume | Conteúdo | Perder significa |
| --- | --- | --- |
| `deliverydq_dados` | `deliverydq.db` (todas as lojas), `backups/` e o segredo de sessão | perder tudo |
| `deliverydq_downloads` | instaladores do app desktop | publicar os instaladores de novo |
| `deliverydq_caddy_dados` | certificados HTTPS | emitir os certificados de novo (há limite semanal) |
| `deliverydq_pg_dados` | banco Postgres (só com `compose.postgres.yaml`) | perder tudo |

Os volumes sobrevivem a `stop`, `down`, reinicialização do servidor e atualização. Só são apagados
com `docker compose down -v` ou `docker volume rm`.

### Cópia de segurança (SQLite, o padrão)

O sistema já guarda sozinho uma cópia consistente por dia em `backups/` dentro do volume, mantendo as
7 mais recentes. Isso protege contra erro de uso, **não contra a perda do servidor**. Leve as cópias
para fora:

```bash
# Copia as cópias diárias para a pasta atual do servidor
docker compose cp deliverydq:/data/backups ./backups-$(date +%F)
```

Agende isso (por exemplo, com `cron`) e envie a pasta para outro lugar: outro servidor, S3, Google
Drive via `rclone`. Pelo painel também dá: **Conta → Cópias de segurança → Baixar**.

Para uma cópia completa do volume (banco, cópias e segredo de sessão), pare o sistema antes, para o
arquivo não ser copiado no meio de uma gravação:

```bash
docker compose stop deliverydq
docker run --rm -v deliverydq_dados:/data:ro -v "$PWD":/copia alpine \
  tar czf /copia/deliverydq-dados-$(date +%F).tgz -C /data .
docker compose start deliverydq
```

### Restaurar

**Pelo painel (o caminho normal):** **Conta → Cópias de segurança → Restaurar**, escolhendo uma cópia
guardada ou enviando um arquivo `.db`. O arquivo é conferido antes e os dados atuais ficam em
`backups/antes-de-restaurar-…`, para desfazer.

**Servidor novo, a partir do arquivo do volume:**

```bash
docker compose up -d --build         # cria os volumes
docker compose stop deliverydq
docker run --rm -v deliverydq_dados:/data -v "$PWD":/copia alpine \
  sh -c "rm -rf /data/* /data/.session-secret && tar xzf /copia/deliverydq-dados-AAAA-MM-DD.tgz -C /data && chown -R 1000:1000 /data"
docker compose start deliverydq
```

O `chown 1000:1000` devolve os arquivos ao usuário sem privilégios que roda o sistema.

**Só com uma cópia diária (`deliverydq-AAAA-MM-DD.db`):**

```bash
docker compose stop deliverydq
docker compose cp ./deliverydq-AAAA-MM-DD.db deliverydq:/data/deliverydq.db
docker run --rm -v deliverydq_dados:/data alpine \
  sh -c "rm -f /data/deliverydq.db-wal /data/deliverydq.db-shm && chown 1000:1000 /data/deliverydq.db"
docker compose start deliverydq
```

Faça um teste de restauração antes de abrir para clientes. Cópia nunca restaurada não é garantia.

### Trazer os dados que já existem (instalação sem Docker)

O banco atual nunca é alterado por estes passos: ele só é copiado.

1. Na instalação atual, faça uma cópia em **Conta → Cópias de segurança** e baixe o arquivo `.db`
   (ou pegue o mais recente de `backups/`). Não copie o `deliverydq.db` com o sistema aberto.
2. Suba o Docker e crie uma conta qualquer só para entrar.
3. Em **Conta → Cópias de segurança → Restaurar**, envie o arquivo. Todas as lojas, pedidos e contas
   da instalação antiga passam a valer.
4. Use o **mesmo `SESSION_SECRET`** da instalação antiga. Ele também protege os tokens gravados
   (WhatsApp, iFood, gateways de pagamento, NFC-e, verificação em duas etapas); com outro segredo,
   cada loja teria de conectar tudo de novo.

### Usar o Postgres

```bash
# no .env: POSTGRES_PASSWORD=<senha longa> e
# COMPOSE_FILE=compose.yaml:compose.prod.yaml:compose.postgres.yaml
docker compose up -d --build
```

Para levar os dados do SQLite que já está no volume para o Postgres (o SQLite só é lido):

```bash
docker compose stop deliverydq
docker compose run --rm deliverydq node dist-server/migrar-postgres.cjs
docker compose start deliverydq
```

Cópia de segurança e restauração do Postgres:

```bash
docker compose exec db pg_dump -U deliverydq -Fc deliverydq > deliverydq-$(date +%F).dump
docker compose exec -T db pg_restore --clean --no-owner -U deliverydq -d deliverydq < deliverydq-AAAA-MM-DD.dump
```

Com Postgres, a tela **Cópias de segurança** continua funcionando, mas gera uma exportação
(`.json.gz`); o backup de verdade é o `pg_dump`.

## 8. Segurança da configuração

- O sistema roda como usuário sem privilégios (`node`), com o sistema de arquivos somente leitura, sem
  capacidades extras do Linux e sem poder ganhar privilégios. Só grava nos volumes e em `/tmp`.
- Em produção só as portas 80 e 443 ficam abertas, e quem as atende é o proxy. A porta do sistema
  (3001) e a do Postgres (5432) existem apenas na rede interna do Docker.
- Nenhuma senha ou chave fica nos arquivos do repositório nem na imagem: tudo vem do `.env`, que está
  no `.gitignore` e no `.dockerignore`. Guarde uma cópia do `.env` fora do servidor.
- A conta de demonstração (senha pública) não existe em produção: o `compose.prod.yaml` a desliga.
- Rode **um contêiner `app` só** por banco. As atualizações ao vivo do painel, o limite de tentativas
  de login e as filas valem por processo; duas cópias do `app` causariam envios duplicados.

## 9. Problemas comuns

| Sintoma | Causa provável e o que fazer |
| --- | --- |
| `Defina DOMINIO no .env` ou `Defina SESSION_SECRET no .env` ao subir | Falta a variável no `.env`. O Docker recusa subir a produção sem elas. |
| `deliverydq` fica `unhealthy` ou reiniciando | `docker compose logs --tail 100 deliverydq`. O servidor escreve o motivo antes de sair (por exemplo, não conseguiu conectar ao Postgres). |
| O site não abre em `https://` | Confira se o domínio aponta para o servidor (`dig +short SEU_DOMINIO`), se as portas 80 e 443 estão liberadas no firewall e no provedor, e `docker compose logs proxy`. |
| Certificado não é emitido | O Let's Encrypt precisa alcançar a porta 80. Com a Cloudflare na frente, use o modo "Full (strict)" ou desligue o proxy laranja na primeira emissão. |
| Mudei dados da empresa e não apareceu | As variáveis `VITE_*` entram na construção: `docker compose up -d --build`. |
| `port is already allocated` | Outra aplicação usa a porta. No teste local, mude `PORTA_LOCAL` no `.env`. No servidor, pare o que ocupa a 80/443 (`sudo ss -ltnp`). |
| Erro de permissão em `/data` | O volume foi preenchido por outro usuário. Devolva ao usuário do sistema: `docker run --rm -v deliverydq_dados:/data alpine chown -R 1000:1000 /data`. |
| `env file .env not found` | Versão antiga do Docker Compose. Atualize para 2.24 ou mais nova, ou crie o `.env` (`cp .env.example .env`). |
| Disco cheio | `docker system df` mostra o uso. `docker image prune -f` remove imagens antigas. Os registros já são limitados: 50 MB por serviço no arquivo do contêiner e, em produção, o diário do servidor segue o `SystemMaxUse` de `/etc/systemd/journald.conf`. |
| Todos saíram do sistema depois de uma troca | O `SESSION_SECRET` mudou. Sessões abertas deixam de valer e os tokens gravados precisam ser informados de novo; por isso guarde o `.env`. |

## Conferir depois de subir

Roteiro para a primeira subida (e para repetir depois de mudanças nos arquivos de Docker):

1. `docker compose ps`: `deliverydq` aparece como `healthy`.
2. `curl -s http://localhost:3001/api/health` (teste local) ou `curl -s https://SEU_DOMINIO/api/health`:
   responde `{"ok":true,...}`.
3. Crie uma conta, cadastre um produto e faça um pedido pelo PDV.
4. `docker compose restart deliverydq` e confira que a conta, o produto e o pedido continuam lá.
5. `docker compose down` e `docker compose up -d`: os dados continuam (o volume não foi apagado).
6. `docker compose exec deliverydq id`: o usuário é `node` (uid 1000), não `root`.
7. `docker compose exec deliverydq sh -c "touch /app/teste"`: precisa falhar (sistema de arquivos somente leitura).
8. Em produção: `curl -sI http://SEU_DOMINIO` redireciona para `https://`, e
   `curl -sI https://SEU_DOMINIO/assets/<um arquivo .js>` traz `content-encoding`.
9. Com Postgres: `docker compose exec db pg_isready -U deliverydq` responde `accepting connections`.
