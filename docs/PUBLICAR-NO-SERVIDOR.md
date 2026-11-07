# Publicar o MaisPedidos num servidor

Roteiro para colocar o sistema no ar para clientes pagantes. Vale para qualquer
servidor Linux com Node.js 22.5 ou mais novo (VPS, Railway, Render, Fly.io etc.).

## 1. Preparar

```bash
git clone <repositório> maispedido && cd maispedido
npm ci
cp .env.example .env
```

Preencha o `.env`. Obrigatório para vender:

| Variável | O que colocar |
|---|---|
| `NODE_ENV` | `production` |
| `SESSION_SECRET` | resultado de `openssl rand -hex 32` |
| `MAISPEDIDO_DATA_DIR` | pasta **vazia** e fora do projeto, ex.: `/var/lib/maispedido` |
| `MAISPEDIDO_WEB_DIR` | `./dist` |
| `PUBLIC_APP_URL` e `VITE_PUBLIC_APP_URL` | o endereço do sistema, ex.: `https://app.seudominio.com.br` |
| `TRUST_PROXY` | `1` se houver Nginx, Cloudflare ou o proxy do provedor na frente |
| `ADMIN_EMAILS` | o seu e-mail. Deixe em branco na primeira subida: só vira administrador a conta que já existia quando o e-mail entrou aqui (veja o passo 1 de "Depois de subir") |
| `ASAAS_API_KEY`, `ASAAS_AMBIENTE`, `ASAAS_WEBHOOK_TOKEN` | opcional: cobrança automática dos planos pelo Asaas (veja o passo 7) |
| `COBRAR_PLANOS` | `1` para cobrar os planos: contas novas testam o CRM por 14 dias e, sem plano ativo, param de receber pedidos novos |
| `VITE_EMPRESA_*` e `VITE_SUPORTE_*` | razão social, CNPJ, cidade e contatos do suporte |
| `DATABASE_URL` | opcional: banco Postgres em vez do SQLite (veja "Banco de dados: SQLite ou Postgres", no fim) |

Recomendado: `RESEND_API_KEY` e `EMAIL_FROM` para a recuperação de senha por e-mail.

> Use uma pasta de dados vazia: na primeira abertura, o sistema importa os
> `data/*.json` da pasta de dados. Os do repositório são dados de demonstração.

## 2. Gerar e iniciar

```bash
npm run build          # interface (usa as variáveis VITE_* do .env)
npm run build:server   # servidor num único arquivo, dist-server/index.cjs
npm run start:prod     # node dist-server/index.cjs
```

Mantenha o processo rodando com o gerenciador do provedor, `systemd` ou `pm2`
(`pm2 start dist-server/index.cjs --name maispedido`).

- Em produção o servidor **não sobe** sem `MAISPEDIDO_DATA_DIR` (ou `DATABASE_URL`): a pasta
  `data/` do repositório tem contas de exemplo com senha conhecida.
- Com SQLite, rode **um processo só** (nada de `pm2 -i max`/modo cluster). O limite de
  tentativas de login fica na memória do processo; para vários processos, use o Postgres.

## 3. HTTPS e domínio

Coloque o sistema atrás de HTTPS (Nginx + Let's Encrypt, Cloudflare ou o HTTPS
do provedor). O cardápio digital e o login não devem funcionar em `http://`.

- O servidor já manda os cabeçalhos de segurança (CSP, HSTS quando a conexão é HTTPS,
  `nosniff`, `X-Frame-Options`). Com proxy na frente, defina `TRUST_PROXY=1` para o HSTS
  e o limite de tentativas enxergarem o HTTPS e o IP reais.
- Ligue a **compressão** (gzip ou brotli) no proxy: o Node não comprime as respostas. No
  Nginx, `gzip on; gzip_types text/css application/javascript application/json image/svg+xml;`.
  A Cloudflare já comprime sozinha.
- Os arquivos de `/assets` ficam em cache por um ano (o nome muda a cada build); o
  `index.html` e o `sw.js` são sempre conferidos, então a versão nova chega logo.

## 4. Depois de subir

1. Abra o sistema e cadastre-se com o seu e-mail. Depois coloque esse e-mail em
   `ADMIN_EMAILS`, reinicie o servidor e confira se aparece **Conta → Segurança → Administração**.
   A ordem importa: o cadastro é aberto e não confirma o e-mail, então uma conta criada
   depois que o e-mail entrou na lista não vira administradora (o log do servidor avisa).
   Tirar o e-mail da lista e reiniciar tira o acesso.
2. Em **Conta → Cópias de segurança**, faça uma cópia e baixe o arquivo.
3. Configure uma cópia fora do servidor, por exemplo um `cron` diário que copie
   `MAISPEDIDO_DATA_DIR/backups` para outro lugar (outro servidor, S3, Google Drive
   via `rclone`). Uma cópia que só existe no mesmo disco não protege contra a perda do servidor.
4. Abra `/termos` e `/privacidade` e confira os dados da empresa.
5. Teste "Esqueci minha senha" com uma conta sua.
6. Planos: quando um cliente pagar, abra **/admin**, escolha o plano (Essencial, CRM
   ou CRM AI) e ative até a data paga. Os pedidos de contratação feitos na tela de
   planos aparecem no cartão do cliente. Preços e o que cada plano inclui ficam em
   `src/config/planos.ts`.
7. Cobrança automática (opcional): crie a conta no Asaas, teste primeiro com
   `ASAAS_AMBIENTE=sandbox` e a chave do ambiente de testes. No Asaas, cadastre o webhook
   com a URL `https://SEU_DOMINIO/api/billing/asaas/webhook`, o token igual a
   `ASAAS_WEBHOOK_TOKEN` e os eventos de cobrança e de assinatura. Faça uma assinatura de
   teste pela tela de planos, pague no sandbox e confira se o plano ativa sozinho. Só então
   troque para `ASAAS_AMBIENTE=producao` com a chave de produção. Use junto com `COBRAR_PLANOS=1`.
8. Atendente de IA no WhatsApp (opcional, plano CRM AI): crie uma chave em
   console.anthropic.com e coloque em `ANTHROPIC_API_KEY`. Cada resposta do atendente é uma
   chamada paga à API do Claude, cobrada na conta dona da chave. O atendente usa o WhatsApp
   oficial (Cloud API) já conectado; cada loja liga o seu em **Atendente de IA** e pode testar
   pelo próprio painel antes de ligar.
9. Equipe de IA (opcional): cada agente responde por uma IA diferente, escolhida pelo que ela faz
   melhor. Hoje respondem o **Leo** (vendas, Claude Haiku), a **Lia** (criativos, Claude Sonnet, com
   imagens por GPT Image e FLUX) e o **Bruno** (financeiro, DeepSeek). Coloque só as chaves das IAs que
   for usar: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (platform.openai.com), `GEMINI_API_KEY`
   (aistudio.google.com), `DEEPSEEK_API_KEY` (platform.deepseek.com) e `BFL_API_KEY` (bfl.ai). Agente
   sem a chave da IA dele aparece como "não configurado". Para trocar a IA de um agente, sem mexer no
   código: `AI_AGENT_BRUNO=anthropic:claude-opus-5-5`, por exemplo.
   - Cada conversa e cada imagem é uma chamada paga, cobrada na conta de cada fornecedor. O plano CRM AI
     limita os usos por agente; fora dele, vale `AI_FREE_MONTHLY_LIMIT` (padrão 20 por mês).
   - Os agentes recebem só o cardápio e números agregados da loja, nunca nome, telefone ou endereço de
     cliente. O DeepSeek processa os dados na China; a Política de Privacidade já informa isso.
   - Antes de fixar a IA de um agente, teste: rode as mesmas 20 perguntas reais em duas IAs e compare as
     respostas sem saber qual é qual. O modelo e o preço de cada fornecedor mudam com frequência.

### Antes de abrir para clientes

- [ ] O servidor subiu com `NODE_ENV=production` e `MAISPEDIDO_DATA_DIR` (ou `DATABASE_URL`).
- [ ] O site abre em `https://`, e `http://` redireciona para ele.
- [ ] A compressão está ligada: no navegador (F12 → Rede), os arquivos `.js` vêm com
      `content-encoding: gzip` ou `br`.
- [ ] **Teste de restauração:** faça uma cópia em **Conta → Cópias de segurança**, crie um
      produto de teste, restaure a cópia e confira que o produto sumiu. Faça o mesmo com a cópia
      guardada fora do servidor (passo 3), num servidor de testes. Cópia nunca restaurada não é garantia.
- [ ] O monitor de disponibilidade aponta para `/api/health` e manda alerta (desligue o
      processo um minuto para ver o aviso chegar).
- [ ] Pedido de ponta a ponta numa loja de teste: cardápio digital no celular, pedido com
      entrega, aceite no painel, impressão da comanda, link do entregador e pagamento em
      sandbox. Depois, apague a loja de teste ou deixe-a sem plano.

## 5. Atualizar

```bash
git pull && npm ci && npm run build && npm run build:server
# reinicie o processo
```

O banco fica em `MAISPEDIDO_DATA_DIR` e não é tocado pela atualização. Faça uma
cópia em **Conta → Cópias de segurança** antes de atualizar.

A cada envio para a `main`, o GitHub Actions (`.github/workflows/ci.yml`) roda os
testes, a checagem de tipos e os builds. Só atualize o servidor com o CI verde.

## 6. Monitoramento de erros

Erros do servidor, do navegador (painel, PDV, cardápio) e dos apps desktop ficam em
**/admin → Erros do sistema**. Erros iguais viram um registro só, com a contagem.

- Com `RESEND_API_KEY`/`EMAIL_FROM` configurados, um erro **novo** manda e-mail para
  os endereços de `ADMIN_EMAILS` (no máximo 5 por hora).
- Para receber os erros dos computadores dos clientes, defina `ERROR_INGEST_KEY` no
  servidor e use o mesmo valor em `ERROR_REPORT_KEY` ao gerar o app desktop.
- Para saber se o servidor caiu, aponte um monitor de disponibilidade (UptimeRobot,
  Better Stack etc.) para `https://SEU_DOMINIO/api/health`.

## 7. App desktop: nuvem, atualização automática e assinatura

O app desktop pode funcionar de dois jeitos, escolhidos no ícone perto do relógio
(**Conexão…**):

- **Na nuvem (recomendado):** abre o sistema deste servidor. Todos os computadores e
  celulares da loja veem os mesmos pedidos, e o cardápio digital, o link do entregador e
  os webhooks funcionam pela internet. A impressão direta continua pelo computador.
  Se a internet cair, a tela continua abrindo, o PDV lança pedidos e guarda no computador
  ("Aguardando envio"), e tudo sobe sozinho quando a conexão volta, sem duplicar.
- **Só neste computador:** o modo antigo, com o banco local no próprio PC.

**Gerar o instalador** (no Windows):

```bash
set ERROR_REPORT_KEY=<o mesmo valor de ERROR_INGEST_KEY>
npm run desktop:clientes -- https://app.seudominio.com.br
```

O app instalado sempre abre nesse servidor e não oferece o modo "só neste computador". É esse o instalador dos clientes. O comando para, sem gerar nada, se o endereço for inválido ou se o servidor não responder. Para o seu próprio computador, use `npm run desktop:package`, que gera a versão local e não deve ser distribuída. O mais prático é deixar o
GitHub Actions gerar: configure em **Settings → Secrets and variables → Actions** a
variável `MAISPEDIDO_CLOUD_URL` e o segredo `ERROR_REPORT_KEY`. Depois suba a versão
no `package.json` e crie a tag:

```bash
git tag v0.2.0 && git push --tags
```

O workflow `.github/workflows/release.yml` gera o instalador e cria um rascunho na página
de releases do GitHub.

**Atualização automática:** os apps instalados (instalador NSIS; a versão portátil não se
atualiza) procuram versão nova em `https://SEU_DOMINIO/downloads/desktop/` a cada 6 horas.
Baixam em segundo plano e instalam quando o app é fechado, ou pelo menu **Reiniciar e
atualizar** do ícone perto do relógio. Nunca reiniciam sozinhos no meio do expediente.
Para publicar uma versão:

1. Defina `MAISPEDIDO_DOWNLOADS_DIR` no servidor (ex.: `/var/lib/maispedido-downloads`) e
   crie dentro dela a pasta `desktop`.
2. Copie para essa pasta `desktop` o `MaisPedidos Setup X.Y.Z.exe`, o `.blockmap` e, **por
   último**, o `latest.yml`. O release do GitHub faz isso sozinho se você cadastrar os segredos
   `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` e `DEPLOY_PATH`.

**Assinatura de código:** sem ela, o Windows mostra "Editor desconhecido" ao instalar.
Compre um certificado de assinatura de código (OV ou EV, de Certum, Sectigo, DigiCert etc.)
ou use o Azure Trusted Signing. Com um arquivo `.pfx`, cadastre no GitHub os segredos
`CSC_LINK` (o `.pfx` em base64) e `CSC_KEY_PASSWORD`, e o build assina sozinho. Depois da
primeira versão assinada, defina `build.win.publisherName` no `package.json` com o nome
exato do certificado: a partir daí, o app só aceita atualizações assinadas por você.

## 8. Nota fiscal (NFC-e)

A NFC-e é emitida pela [Focus NFe](https://focusnfe.com.br), com conta, certificado A1 e
CSC da própria loja. Cada loja configura em **Notas fiscais → Configuração**: CNPJ, token
da Focus NFe, NCM padrão (e por produto), CFOP e CSOSN/CST. O token é gravado
criptografado (`FISCAL_TOKEN_ENCRYPTION_KEY`; sem ela, a chave vem do `SESSION_SECRET`.
Trocar o `SESSION_SECRET` obriga cada loja a informar o token de novo).

O mesmo vale para a **verificação em duas etapas** (Conta → Segurança): o segredo do
aplicativo autenticador é gravado criptografado com `TWO_FACTOR_ENCRYPTION_KEY` (ou, sem
ela, com a chave derivada do `SESSION_SECRET`). Se a chave mudar, o código do aplicativo
deixa de conferir e a pessoa entra com um código de recuperação; quem perdeu o celular e
os códigos pede ao administrador, que desativa a 2FA da conta em **/admin**.

Oriente cada loja a emitir primeiro em **homologação** e a conferir NCM, CFOP e CSOSN com
o contador antes de passar para **produção**. A nota pode ser emitida pelo painel ou sair
sozinha quando o pedido é finalizado.

## 9. Avisos de status no WhatsApp (modelos da Meta)

**Conexão do número (Embedded Signup v4).** As versões 2 e 3 foram descontinuadas pela Meta em 15/10/2026. No painel do
aplicativo, crie uma configuração de **Facebook Login for Business** com os produtos desejados e coloque o id dela em
`WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`. Confira o resultado em **WhatsApp → Embedded Signup Builder → Check a launch
config**. O aplicativo precisa ser Tech Provider ou Solution Partner. Depois de conectar, a loja precisa cadastrar uma
forma de pagamento no WhatsApp Manager. Número com verificação em duas etapas precisa desativá-la antes de conectar.

O cliente final recebe uma mensagem quando o pedido é aceito, sai para entrega (ou fica
pronto para retirada), é concluído ou cancelado. Sai pelo WhatsApp oficial (Cloud API) já
conectado em **WhatsApp**, e cada loja liga as etapas em **Avisos de status no WhatsApp**
(tudo começa desligado). Não precisa de variável de ambiente nova; use `PUBLIC_APP_URL` para
o link de acompanhamento do pedido sair na mensagem.

**Regra da Meta:** dentro de 24 horas depois da última mensagem do cliente, a loja pode mandar
texto livre; fora disso só vale um **modelo (template) aprovado**. Por isso, o texto da etapa
só sai se o cliente falou com a loja nas últimas 24 horas. Para os demais casos, cada loja
precisa criar e aprovar modelos no **WhatsApp Manager** (Gerenciador do WhatsApp → Modelos de
mensagem), na categoria **Utilidade** (acompanhamento de pedido), idioma `pt_BR`, com as
variáveis no formato posicional `{{1}}`, `{{2}}`… Exemplo de corpo:

> Olá, {{1}}! Seu pedido #{{2}} na {{3}} foi aceito e já está em preparo.

No painel, em cada etapa, informe o **nome do modelo** (minúsculas, números e sublinhado,
como `pedido_aceito`), o **idioma** e quais dados entram em cada variável, na ordem: nome do
cliente, número do pedido, nome da loja, link de acompanhamento, total ou motivo do
cancelamento. A quantidade de parâmetros precisa ser igual à de variáveis do modelo, senão a
Meta recusa (erro 132000). Etapas sem modelo não são enviadas fora das 24 horas; o motivo
aparece em **Últimos envios**.

Cada etapa é avisada uma vez por pedido, só se o pedido tiver telefone válido e a loja tiver
o WhatsApp conectado. Falhas ficam registradas e não atrapalham o andamento do pedido. O
cancelamento feito pelo botão **Cancelar pedido** do PDV continua usando a mensagem do
motivo e a opção de avisar escolhida ali.

**Automações no WhatsApp (plano CRM).** Em **Clientes → Automações**, cada loja liga as que quiser
(tudo começa desligado): carrinho abandonado, cliente sumido, segundo pedido, pedir avaliação,
cashback vencendo, alerta de nota ruim e resumo do dia. O servidor confere a cada minuto o que está
na hora de enviar (`AUTOMATIONS=0` desliga; rode **um processo só**, como no resto do sistema).

- Ofertas (cliente sumido, segundo pedido, cashback) só vão para quem marcou "quero receber ofertas"
  no cardápio, no máximo uma por cliente a cada 7 dias, e só no horário escolhido pela loja.
- Quem responde **SAIR** no WhatsApp fica fora das automações (os avisos do pedido continuam).
- Fora das 24 horas, igual aos avisos: só com **modelo aprovado** na Meta, que cobra cada envio de
  marketing na conta da loja. Sem modelo, a mensagem fora da janela é registrada como "não enviada".
- Alerta de nota ruim e resumo do dia vão por e-mail (precisa de `RESEND_API_KEY`/`EMAIL_FROM`) e,
  se a loja cadastrar, para o WhatsApp do dono (um número diferente do da loja).
- Pedido feito até 7 dias depois de uma mensagem conta como resultado dela; a tela mostra
  quantos pedidos e quanto cada automação trouxe.

## 10. Estoque e registro de atividades

Nada a configurar no servidor. O estoque baixa quando o pedido é aceito (entra em preparo) e
volta se o pedido for cancelado. O **Registro de atividades** (só o dono vê) guarda 180 dias,
até 2.000 registros por loja; os mais antigos saem sozinhos.
## 11. Banco de dados: SQLite ou Postgres

Sem configurar nada, o servidor guarda tudo num arquivo SQLite (`MAISPEDIDO_DATA_DIR/maispedido.db`).
Serve bem para um servidor só. Com `DATABASE_URL`, o servidor passa a usar um **Postgres**, o que
permite banco gerenciado (Neon, Supabase, RDS, Railway, Render…), backups do provedor e servidor
de aplicação descartável (sem disco persistente para o banco). O sistema funciona igual nos dois.

> Os dados ficam corretos mesmo com dois processos gravando ao mesmo tempo, mas as atualizações
> ao vivo do painel e o limite de tentativas de login ainda valem por processo. Continue com um
> processo do MaisPedidos por vez.

O **app desktop continua sempre no SQLite** do próprio computador, mesmo que a máquina tenha
`DATABASE_URL` definida. No modo "na nuvem", ele usa o banco deste servidor, seja qual for.

**Configurar** (no `.env` ou no painel do provedor):

| Variável | O que colocar |
|---|---|
| `DATABASE_URL` | `postgres://usuario:senha@servidor:5432/maispedido` |
| `DATABASE_POOL_SIZE` | conexões por processo (padrão 10). Some todos os processos e fique abaixo do limite do plano |
| `DATABASE_SSL` | `on` (certificado validado), `off` ou `no-verify` (provedores com certificado próprio). Só vale se a URL não tiver `sslmode=` |
| `DATABASE_SSL_CA` | opcional: arquivo `.pem` da autoridade certificadora, quando o provedor fornece |

**Criar o banco:** crie um banco vazio e um usuário dono dele, por exemplo:

```sql
CREATE USER maispedido WITH PASSWORD 'troque-esta-senha';
CREATE DATABASE maispedido OWNER maispedido;
```

Em banco gerenciado, basta criar o banco no painel e copiar a URL de conexão. As tabelas
(`maispedido_records` e `maispedido_meta`) são criadas sozinhas na primeira inicialização, e de
novo a cada versão que precisar (é seguro iniciar vários processos juntos). Se o servidor não
conseguir conectar, ele não sobe: mostra o motivo (senha, endereço, SSL, banco inexistente) e sai.
Atrás de PgBouncer ou do pooler do provedor, use o modo "transaction" ou "session".

**Trazer os dados de um SQLite que já está em uso:** pare o servidor, aponte `MAISPEDIDO_DATA_DIR`
para a pasta do `maispedido.db` e `DATABASE_URL` para o Postgres novo e rode:

```bash
npm run db:migrar-postgres
```

O arquivo do SQLite só é lido (não é apagado nem alterado). Tudo entra numa única transação, e
a quantidade de documentos de cada coleção é conferida antes de confirmar: se não bater, nada fica
gravado. Se o Postgres já tiver dados (por exemplo, porque o servidor já subiu com ele e criou a
conta do administrador), a migração recusa; para apagar o que está lá e copiar de novo, use
`npm run db:migrar-postgres -- --substituir`. Para usar outro arquivo: `-- --origem /caminho/maispedido.db`.
Depois, inicie o servidor com `DATABASE_URL` e confira os dados. Para voltar ao SQLite, basta
tirar a `DATABASE_URL` (o `maispedido.db` antigo continua lá, sem as alterações feitas no Postgres).

**Cópias de segurança com Postgres:**

- O backup de verdade do banco é **responsabilidade do provedor**: ative o backup automático
  (com recuperação a um ponto no tempo, se o plano tiver) ou agende um `pg_dump` diário, por exemplo
  `pg_dump "$DATABASE_URL" -Fc -f maispedido-$(date +%F).dump`, guardado fora do servidor.
  Restaurar um dump: `pg_restore --clean --no-owner -d "$DATABASE_URL" arquivo.dump`.
- A tela **Conta → Cópias de segurança** continua funcionando, mas lá as cópias são uma
  **exportação lógica** (`.json.gz`: um documento JSON por linha, compactado), gravada em
  `MAISPEDIDO_DATA_DIR/backups` do servidor. Serve para baixar uma cópia, desfazer uma restauração e
  levar os dados para outro servidor (inclusive de volta para um com SQLite, que aceita esse
  arquivo). Ela é feita sem travar o sistema, mas exporta o banco inteiro: em bancos grandes, demora.
- Ao restaurar, o arquivo é conferido inteiro (formato, ordem e contagem no fim) e entra numa
  única transação; um arquivo cortado ou adulterado é recusado sem mexer nos dados.
  Um arquivo `.db` do SQLite não é restaurado pelo painel no modo Postgres: use `npm run db:migrar-postgres`.
## 12. Pagamentos online da loja (Pix automático e maquininha)

Cada loja conecta a **própria** conta (não é a conta do Asaas que cobra os planos) em
**Configurações → Pagamentos**:

- **Pix automático**: Mercado Pago (access token de produção + assinatura secreta do webhook)
  ou Asaas (chave de API, ambiente sandbox/produção + token do webhook). O pedido em Pix ganha
  um QR dinâmico de 5 minutos (o pedido espera em "Novos" até ser pago e é cancelado 30 minutos depois de o último Pix vencer) e fica pago sozinho. No Asaas o checkout pede o CPF do pagador.
- **Maquininha**: Mercado Pago Point em modo PDV; o PDV envia o valor do pedido para ela.

A tela mostra as URLs de webhook prontas para copiar
(`https://SEU_DOMINIO/api/payments/webhooks/mercadopago/<id>` e `.../asaas/<id>`). Elas usam o
`PUBLIC_APP_URL`, que precisa ser **https** e acessível pela internet. Sem webhook, a tela do
cliente ainda confere o pagamento no provedor a cada 20 segundos. As credenciais ficam
criptografadas com chave derivada do `SESSION_SECRET` (trocá-lo obriga a informar de novo).
Sem gateway conectado, continua o Pix pela chave da loja com conferência manual.
## 13. iFood (pedidos do iFood no PDV)

O MaisPedidos usa a **Merchant API** do iFood como **aplicativo distribuído**: um único
aplicativo do SaaS, e cada loja autoriza esse aplicativo no Portal do Parceiro com um
código de vínculo. O servidor guarda os tokens de cada loja criptografados e busca os
eventos de todas as lojas vinculadas a cada 30 segundos (o polling também mantém a loja
aberta no app do iFood).

1. Crie a conta em [developer.ifood.com.br](https://developer.ifood.com.br) com o CNPJ da
   empresa do MaisPedidos e cadastre um aplicativo **distribuído** com os módulos
   **Merchant**, **Order** e **Events**.
2. Copie o *client id* e o *client secret* para o `.env` e reinicie:
   ```
   IFOOD_CLIENT_ID=...
   IFOOD_CLIENT_SECRET=...
   # Opcional: chave própria para criptografar os tokens das lojas (sem ela, vem do SESSION_SECRET)
   IFOOD_TOKEN_ENCRYPTION_KEY=
   # Opcional: IFOOD_POLLING=0 desliga a busca de pedidos (ex.: servidor de testes)
   ```
3. **Homologação:** antes de atender lojas reais, o iFood homologa o aplicativo com lojas
   de teste (pedidos de teste, confirmação, despacho, cancelamento, polling a cada 30 s e
   acknowledgment). Rode o roteiro de homologação do portal com uma loja de teste vinculada
   em **Início → iFood**. Só depois da aprovação as lojas reais conseguem autorizar o app.
4. Rode o polling num único servidor por banco: dois servidores com o mesmo banco
   buscariam os mesmos eventos. O app desktop não tem as credenciais e não faz polling.

Para o lojista: **Início → iFood → Gerar código de vínculo**, autorizar no Portal do
Parceiro e colar o código de autorização. Trocar o `SESSION_SECRET` (sem
`IFOOD_TOKEN_ENCRYPTION_KEY`) obriga as lojas a vincular de novo.
