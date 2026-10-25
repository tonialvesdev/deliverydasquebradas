# Publicar o MaisPedido num servidor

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
| `ADMIN_EMAILS` | o seu e-mail (cadastre-se no sistema com ele) |
| `ASAAS_API_KEY`, `ASAAS_AMBIENTE`, `ASAAS_WEBHOOK_TOKEN` | opcional: cobrança automática dos planos pelo Asaas (veja o passo 7) |
| `COBRAR_PLANOS` | `1` para cobrar os planos: contas novas testam o CRM por 14 dias e, sem plano ativo, param de receber pedidos novos |
| `VITE_EMPRESA_*` e `VITE_SUPORTE_*` | razão social, CNPJ, cidade e contatos do suporte |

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

## 3. HTTPS e domínio

Coloque o sistema atrás de HTTPS (Nginx + Let's Encrypt, Cloudflare ou o HTTPS
do provedor). O cardápio digital e o login não devem funcionar em `http://`.

## 4. Depois de subir

1. Abra o sistema, cadastre-se com o e-mail de `ADMIN_EMAILS` e confira se aparece
   **Conta → Segurança → Administração**.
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

## 5. Atualizar

```bash
git pull && npm ci && npm run build && npm run build:server
# reinicie o processo
```

O banco fica em `MAISPEDIDO_DATA_DIR` e não é tocado pela atualização. Faça uma
cópia em **Conta → Cópias de segurança** antes de atualizar.
