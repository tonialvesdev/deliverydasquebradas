# MaisPedido AI · V0.1

Protótipo funcional de inteligência para delivery. O usuário cria a conta, informa os dados básicos do estabelecimento e recebe um Delivery Score determinístico com gargalo e recomendações personalizadas.

## Stack

React, Vite, TypeScript, React Router, Express e arquivos JSON locais.

## Executar

```bash
npm install
npm run dev
```

Acesse `http://localhost:5173`. A API local atende em `http://localhost:3001`. Para demonstração, use `marina@burgerhouse.com` e senha `123456`.

## Apresentar o sistema

Duplo clique em **`launcher\MaisPedido AI.exe`** (ou em `Apresentar MaisPedido.cmd`, na raiz).

O executável é um aplicativo Windows nativo: abre **a janela de login**, sobe a API e a interface sozinho por trás e, depois de entrar, mostra o sistema **dentro da mesma janela** (WebView2). Não abre navegador e não pede terminal.

- Errou a senha? A mensagem aparece na própria tela.
- Fechou a janela? Os serviços que ele subiu são encerrados junto.
- Reabriu depois de já ter entrado? A sessão fica guardada no perfil do WebView2 e o sistema abre direto no painel.
- Botão **"Usar acesso de demonstração"**: entra com a conta de demonstração em um clique.

Se preferir o modo sem janela nativa (útil em servidor ou para depurar), existe a versão em Node:

```bash
node launcher/painel.mjs                  # sobe tudo e abre no navegador padrão
node launcher/painel.mjs --sem-navegador
node launcher/painel.mjs --producao       # só a API, servindo o build de dist/
```

### Recompilar o executável

Não precisa de Visual Studio completo: o script usa o compilador C# (Roslyn) das Build Tools e as bibliotecas do WebView2 já guardadas em `launcher\deps`.

```powershell
powershell -ExecutionPolicy Bypass -File launcher\build.ps1
```

### Conta de demonstração

| Campo | Valor |
|---|---|
| Email | `demo@maispedido.ai` |
| Senha | `maispedido2026` |

A conta é definida em [`data/demo-account.json`](data/demo-account.json) (versionado, sem dados de cliente) e **criada automaticamente** no primeiro boot do servidor — sobrevive a restaurações dos dados. Na tela de login do navegador ela aparece com o botão "Preencher automaticamente", exibido apenas quando o servidor roda com `MOSTRAR_CREDENCIAIS_DEMO=1` (os dois launchers já ligam essa flag). `DESATIVAR_DEMO=1` desliga o provisionamento e `DEMO_EMAIL` troca o email.

## Sessão

O login devolve um token assinado (HMAC-SHA256) com validade padrão de 30 dias, então a sessão **sobrevive ao reinício da API**. Defina o segredo antes de publicar:

```bash
# .env (não versionado)
SESSION_SECRET=<openssl rand -hex 32>
SESSION_TTL_DAYS=30
```

Sem `SESSION_SECRET`, o servidor gera um `.session-secret` local (também fora do controle de versão) e avisa no console. Se nem isso for possível, o segredo passa a valer só até o próximo reinício — e o console informa.


```bash
npm test
npm run build
```

## Estrutura

- `src/agents/diagnostic`: regras, pesos, score e recomendações.
- `src/pages`: landing, autenticação, onboarding, dashboard e placeholder de planos.
- `src/services/api`: cliente HTTP que isola o frontend da persistência.
- `server/database`: repositório JSON substituível por PostgreSQL/Supabase no futuro.
- `server/services`: coleta, cálculo e persistência do diagnóstico.
- `data`: usuários, negócios, produtos, clientes, pedidos, diagnósticos, campanhas e conversas.

## Planos e permissões

Os contratos ficam em `data/subscriptions.json` (criado automaticamente na primeira alteração) e são avaliados no backend a cada requisição. O plano `traffic_management` representa clientes `traffic_client` com contrato ativo e libera as versões básicas de Diagnóstico, Bia e Leo. O `crm_ai` custa R$ 99,99/mês, é independente e libera o acesso ampliado a Diagnóstico, Leo, Bia, Nina e Max, com limites mensais configuráveis por agente.

O botão de CRM AI registra somente interesse (`202 Accepted`): não cria nem confirma pagamento. A integração de cobrança deve atualizar contratos reais pela rota administrativa protegida `PUT /api/access/admin/users/:userId/subscriptions/:planId`, autenticada por um usuário com `role: "admin"`. Status `pending`, `past_due`, `cancelled` e `expired` nunca liberam recursos. Não existe provedor de pagamentos configurado nesta versão.

O endpoint pago atual, `POST /api/businesses/:id/diagnostics`, é protegido no servidor e retorna `403` sem plano elegível ou `429` ao atingir o limite. A leitura normal do painel preserva o diagnóstico gratuito já existente. Bia, Leo, Nina e Max continuam preparados no catálogo de permissões, aguardando as rotas/serviços de IA já existentes em uma integração futura; Lia, Dante e Bruno permanecem bloqueados para planos superiores.

## Diagnóstico

As categorias marketing, ticket, vendas, fidelização, tráfego e oferta recebem notas de 0 a 100. O score é uma média ponderada centralizada em `src/agents/diagnostic/config.ts`. O menor indicador torna-se o gargalo principal, e as três menores áreas produzem recomendações práticas. Não há chamada de LLM nesta versão; `LLM_API_KEY` está apenas documentada em `.env.example` para evolução futura.

## Dados e novos agentes

Os mocks podem ser alterados diretamente em `data/*.json`. Para incluir um agente futuro, adicione sua definição à interface de agentes e conecte a nova capacidade por um serviço no backend, preservando o contrato da API.

## Limitações da V0.1

Autenticação e senhas são exclusivamente demonstrativas. Não há pagamentos, integrações externas, automações, banco externo ou aplicativo mobile. Os arquivos JSON não são apropriados para uso concorrente em produção.

## Próximos passos

Migrar a camada de repositório para banco transacional, usar autenticação real, adicionar importação de dados e conectar agentes a LLMs no backend.
