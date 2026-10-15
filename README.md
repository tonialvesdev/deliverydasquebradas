# MaisPedido AI

Plataforma de gestão para operações de delivery. O MaisPedido reúne pedidos, cardápio, clientes, áreas de entrega e indicadores do negócio em um único painel, com diagnóstico operacional e recomendações baseadas nos dados cadastrados.

## Funcionalidades

- cadastro e autenticação de usuários;
- onboarding do estabelecimento;
- painel com faturamento, ticket médio, volume de pedidos e recompra;
- Delivery Score com análise de marketing, vendas, tráfego, oferta e fidelização;
- gestão de cardápio, disponibilidade e preços;
- PDV para entrega, retirada e atendimento em mesa;
- acompanhamento e importação de pedidos;
- configuração de áreas e taxas de entrega no mapa;
- impressão de pedidos;
- integração com WhatsApp Cloud API;
- integração com Meta Pixel, Conversions API e Lead Ads;
- controle de planos, permissões e limites de uso.

## Tecnologias

- React 18, TypeScript e Vite;
- React Router;
- Express;
- Vitest;
- Electron para distribuição no Windows;
- arquivos JSON para persistência local.

## Requisitos

- Node.js 20 ou superior;
- npm;
- Windows 10 ou 11 para gerar e executar a versão desktop.

## Instalação

Clone o repositório e instale as dependências:

```bash
npm install
```

Para desenvolvimento, inicie a interface e a API juntas:

```bash
npm run dev
```

A interface ficará disponível em `http://localhost:5173` e a API em `http://localhost:3001`.

## Conta de demonstração

O ambiente local cria uma conta de demonstração no primeiro início:

| Campo | Valor |
| --- | --- |
| E-mail | `demo@maispedido.ai` |
| Senha | `maispedido2026` |

As credenciais vêm de `data/demo-account.json`. Para exibir o preenchimento automático na tela de login, inicie o sistema pelo launcher ou defina `MOSTRAR_CREDENCIAIS_DEMO=1`. Use `DESATIVAR_DEMO=1` para não criar a conta.

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia frontend e API em modo de desenvolvimento |
| `npm run dev:client` | Inicia somente o frontend |
| `npm run dev:server` | Inicia somente a API |
| `npm run build` | Valida o TypeScript e gera o frontend de produção |
| `npm start` | Inicia a API |
| `npm test` | Executa a suíte de testes |
| `npm run desktop:prepare` | Gera o frontend e empacota a API para o Electron |
| `npm run desktop:package` | Gera os executáveis do Windows |

## Launcher de apresentação

No Windows, execute `Apresentar MaisPedido.cmd` para iniciar o ambiente de apresentação. Também é possível usar o launcher pelo terminal:

```bash
node launcher/painel.mjs
node launcher/painel.mjs --sem-navegador
```

## Aplicativo para Windows

Prepare e empacote a aplicação com:

```bash
npm run desktop:package
```

Os instaladores são gerados em uma pasta temporária informada ao final do comando. O pacote inclui a interface, a API e o banco local, sem exigir uma instalação separada do Node.js na máquina de destino.

Para recompilar apenas o launcher nativo:

```powershell
powershell -ExecutionPolicy Bypass -File launcher\build.ps1
```

## Configuração

As variáveis disponíveis estão documentadas em `.env.example` e devem ser definidas no ambiente que inicia a aplicação. As principais são:

| Variável | Finalidade |
| --- | --- |
| `PORT` | Porta da API |
| `SESSION_SECRET` | Segredo usado para assinar sessões |
| `SESSION_TTL_DAYS` | Validade da sessão em dias |
| `WHATSAPP_*` | Credenciais e configuração da WhatsApp Cloud API |
| `META_*` | Credenciais de Pixel, Lead Ads e Conversions API |

Em desenvolvimento, se `SESSION_SECRET` não estiver definido, a aplicação cria o arquivo local `.session-secret`. Em ambientes publicados, configure um segredo longo e aleatório.

## Estrutura do projeto

```text
src/                    interface React
  agents/diagnostic/    cálculo do score e recomendações
  components/           componentes e módulos do painel
  pages/                páginas da aplicação
  services/             cliente da API e sessão
server/                 API Express
  auth/                 senha e sessão
  database/             persistência em JSON
  routes/               endpoints HTTP
  services/             regras de negócio e integrações
data/                   dados locais e conta de demonstração
desktop/                arquivos usados pelo pacote Electron
launcher/               inicialização e ferramentas de apresentação
scripts/                rotinas de build e empacotamento
```

## Dados e segurança

Os dados são armazenados em arquivos JSON. Essa abordagem atende ao uso local e à demonstração, mas não substitui um banco transacional em instalações com múltiplas instâncias ou alta concorrência.

Senhas são protegidas com `scrypt` e salt aleatório. Tokens das integrações são criptografados quando a chave correspondente está configurada. Nunca versione o arquivo `.env`, o `.session-secret` ou credenciais reais de serviços externos.

## Testes e build

Antes de publicar uma alteração, execute:

```bash
npm test
npm run build
```
