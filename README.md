# Delivery das Quebradas

Plataforma de gestão para operações de delivery. O Delivery das Quebradas reúne pedidos, cardápio, clientes, áreas de entrega e indicadores do negócio em um único painel, com diagnóstico operacional e recomendações baseadas nos dados cadastrados.

## Funcionalidades

- cadastro e autenticação de usuários;
- onboarding do estabelecimento;
- painel com faturamento, ticket médio, volume de pedidos e recompra;
- Delivery Score com análise de marketing, vendas, tráfego, oferta e fidelização;
- gestão de cardápio, disponibilidade e preços;
- PDV para entrega, retirada e atendimento em mesa;
- tela da cozinha (KDS) com prazos, itens para riscar e pedidos prontos;
- acompanhamento e importação de pedidos;
- complementos nos produtos (tamanhos, meio a meio, adicionais) com mínimo e máximo de escolhas, preço calculado no servidor e observação por item, no cardápio digital e no PDV;
- horário de funcionamento por dia da semana (até 3 turnos, inclusive passando da meia-noite): o cardápio digital abre e fecha sozinho e mostra quando abre;
- equipe: o dono cadastra funcionários (gerente, atendente, cozinha) com convite por link; cada papel só vê e só consegue fazer o que pode, conferido no servidor;
- pagamento dos planos na conta do Delivery das Quebradas no Mercado Pago (opcional): Pix mês a mês ("Pagar agora") ou cartão com cobrança automática, ativação pelo webhook e cancelamento da renovação;
- Pix no cardápio digital: QR Code e copia e cola (BR Code do Banco Central) com o valor e o número do pedido, aviso "Já paguei" do cliente e confirmação do recebimento no PDV. Com gateway (Pix automático), o código vale 5 minutos, o pedido só vai para a cozinha depois de pago e é cancelado 30 minutos depois de o último Pix vencer;
- pedidos agendados: o cliente escolhe dia e horário (dentro do horário de funcionamento, inclusive com a loja fechada agora); o pedido espera em "Novos" e o aceite automático o manda para a cozinha perto da hora;
- cardápio na mesa por QR Code: um QR por mesa (pronto para imprimir); o cliente pede só com o nome e o pedido entra no PDV e na cozinha como pedido da mesa;
- atendente de IA no WhatsApp (plano CRM AI, com a API do Claude): responde dúvidas sobre cardápio, preços, horário e entrega com as informações da loja, manda o link do cardápio e passa reclamações para a equipe; tela de teste e lista das conversas passadas para a equipe. Com "Anotar pedidos pelo WhatsApp" ligado, monta o pedido na conversa e envia um resumo calculado pelo sistema; o pedido só é registrado quando o cliente toca em "Confirmar pedido". Com a chave da OpenAI no servidor, entende também áudios: a mensagem de voz é transcrita (com os nomes do cardápio como dica), aparece no painel como texto e é respondida como se tivesse sido escrita; se o áudio não der para entender, o cliente é chamado a repetir ou escrever;
- resumo do dia para o dono no WhatsApp: pedidos, faturamento, comparação com o mesmo dia da semana anterior, mais vendido, avaliações (as ruins em destaque), insumos com estoque baixo e quantos pedidos amanhã costuma ter;
- campanhas no WhatsApp por segmento do CRM (quem sumiu, segundo pedido, clientes fiéis ou por etiqueta), com mensagem personalizada, cupom e link do cardápio, fila de envio pelo WhatsApp da loja e quantos voltaram a pedir;
- controle de caixa: abertura com troco, sangrias e reforços, vendas do caixa por forma de pagamento e fechamento com o dinheiro contado (mostra sobra ou falta), com histórico para quem vê relatórios;
- link do entregador: cada entregador recebe um link pessoal (enviado pelo WhatsApp) com as entregas dele, rota no Google Maps, contato do cliente, o que cobrar e os botões "Saí para entrega" e "Entreguei";
- cupons de desconto no cardápio digital (percentual, valor ou entrega grátis, com pedido mínimo, limite de usos, validade e uso único por cliente);
- recuperador de vendas: checkouts do cardápio digital com nome e WhatsApp que não viraram pedido em 20 minutos, com mensagem pronta no WhatsApp (e cupom opcional) e marcação automática quando o cliente volta e pede;
- cashback (em pausa por enquanto): percentual dos produtos volta como crédito quando o pedido é concluído, com pedido mínimo e validade, saldo pelo WhatsApp do cliente e uso no checkout do cardápio;
- cadastro de entregadores, escolha do entregador no pedido e relatório de entregas e valores a pagar;
- prazo pela fila da cozinha (opcional): o prazo mostrado no cardápio, no atendente de IA e no aviso "pedido aceito" sobe sozinho quando há mais pedidos na cozinha do que ela dá conta; com o freio automático ligado, a loja pausa por alguns minutos no cardápio e no iFood quando o prazo de entrega passa do limite, e volta sozinha (ou pelo botão "Voltar a receber agora");
- aviso "saiu para entrega" com o primeiro nome do entregador; se o entregador for escolhido depois que o pedido saiu, o cliente recebe uma mensagem curta dizendo quem está levando;
- avaliação do pedido pelo cliente (1 a 5 estrelas) e painel de satisfação, com a análise de reclamações do Leo: notas baixas, cancelamentos e conversas passadas para a equipe (sem nome, telefone, e-mail ou CPF) viram os problemas que mais se repetem e o que fazer. Não roda com IA que só recebe números agregados (DeepSeek);
- engenharia de cardápio: cada prato com ficha técnica vira estrela, burro de carga, quebra-cabeça ou abacaxi (quanto vende × margem por unidade), com o que fazer em cada caso e a análise do Bruno;
- previsão e compras: pedidos e faturamento previstos para os próximos 7 dias (média do mesmo dia da semana nas últimas 4 semanas) e a lista de compras de insumos pelas fichas técnicas, pronta para copiar e mandar ao fornecedor, com o plano da semana do Bruno;
- comparar com o mercado: ticket, pedidos por dia, cancelamentos, nota e recompra da loja ao lado da mediana de lojas parecidas no servidor. É anônimo: só aparece com 5 lojas ativas ou mais no grupo, e ninguém vê o número de outra loja;
- entrega acompanhada: com pedido em rota, a página do entregador manda a posição (só a última, apagada quando não há mais entrega em rota) e o cliente vê o entregador no mapa do acompanhamento; no PDV, o seletor de entregador sugere pedidos próximos para sair juntos;
- clube de assinatura (em breve): planos mensais da loja com cobrança recorrente;
- CRM: base de clientes com ficha (histórico, etiquetas, anotações e WhatsApp), funil de relacionamento automático (primeiro pedido, recorrente, recuperado, em risco, inativo) e funil de vendas com os leads da Meta, conversas do WhatsApp sem pedido e cadastro manual;
- configuração de áreas e taxas de entrega no mapa;
- vídeos para redes sociais gerados no navegador, sem servidor de vídeo: a Lia cria um Reel vertical de um produto do cardápio, com nome, foto e preço cadastrados, e a tela inicial comemora marcos de pedidos (100, 500, 1.000…) com um vídeo para postar. Saem em MP4 no Chrome e no Edge;
- impressão de pedidos: pelo botão ou, com a comanda automática ligada, sozinha quando o pedido entra em preparo. A fila fica no servidor e o app desktop marcado como "computador de impressão" imprime; com dois computadores ligados, só um imprime cada comanda;
- uso sem internet com licença: o painel e o PDV abrem as cópias guardadas e anotam pedidos sem conexão por até 72 horas depois da última conexão, e nunca além do fim do plano pago ou do teste grátis. A licença é assinada pelo servidor (Ed25519), então editar a data no computador não funciona, e voltar o relógio também não. Conta bloqueada recebe a tela "Acesso suspenso" e as cópias guardadas são apagadas; os pedidos feitos sem internet que ainda não subiram continuam guardados;
- saída da conta apaga do computador os dados da loja (cópias de pedidos, cardápio, áreas de entrega, alertas e a licença), mantendo só as preferências do aparelho, o rascunho do PDV e a fila de pedidos ainda não enviados;
- integração com WhatsApp Cloud API;
- integração com Meta Pixel, Conversions API e Lead Ads;
- planos Essencial, CRM e CRM AI (cada um inclui o anterior) mais a gestão de tráfego pago à parte, com teste grátis de 14 dias, liberação dos módulos pelo plano e limites de uso das IAs. Com `COBRAR_PLANOS=1` (servidor hospedado) a cobrança vale; sem ela tudo fica liberado. Preços e itens em `src/config/planos.ts`.

## Tecnologias

- React 18, TypeScript e Vite;
- React Router;
- Express;
- Vitest;
- Electron para distribuição no Windows;
- SQLite (módulo `node:sqlite` do Node.js) para persistência local;
- Server-Sent Events para atualizar o painel em tempo real.

## Requisitos

- Node.js 22.5 ou superior (o banco usa o SQLite embutido no Node);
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

## Criação de conta

1. A pessoa cria a conta em `/cadastro` com nome, e-mail, senha (mínimo 8 caracteres) e nome da loja, sem aprovação.
2. Com `RESEND_API_KEY` e `EMAIL_FROM`, ela recebe um link de confirmação. Até clicar, explora o painel, mas o cardápio não abre e a loja não recebe pedidos. Sem essas variáveis, nada fica travado.
3. O onboarding faz o diagnóstico da loja.
4. Com `COBRAR_PLANOS=1`, a conta testa o plano CRM por 14 dias, sem cartão. Sem plano ativo, os pedidos novos param, mas os dados ficam guardados.
5. Funcionários entram por convite do dono.
6. O instalador gerado com `DELIVERYDQ_CLOUD_URL` só abre no servidor, com a mesma conta do navegador.

## Conta de demonstração

A conta existe só no ambiente de desenvolvimento e no launcher de apresentação (`Apresentar DeliveryDasQuebradas.cmd`). O instalador não a traz: a instalação nasce vazia.

Para usá-la também no app instalado, nesta máquina, defina a variável de ambiente `DELIVERYDQ_DEMO_SEED_FILE` com o caminho de `data/demo-account.json`.

O ambiente local cria a conta no primeiro início:

| Campo | Valor |
| --- | --- |
| E-mail | `demo@deliverydq.ai` |
| Senha | `deliverydq2026` |

As credenciais vêm de `data/demo-account.json`. Para exibir o preenchimento automático na tela de login, inicie o sistema pelo launcher ou defina `MOSTRAR_CREDENCIAIS_DEMO=1`. Use `DESATIVAR_DEMO=1` para não criar a conta. Com `NODE_ENV=production` a conta **não** é criada (a senha está no repositório), exceto com `HABILITAR_DEMO=1` ou `DELIVERYDQ_DEMO_SEED_FILE`. No servidor de produção em Docker (`compose.prod.yaml`) ela nunca é criada: o arquivo força `HABILITAR_DEMO` vazio. Lá, crie sua própria conta em **Criar conta**.

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Inicia frontend e API em modo de desenvolvimento |
| `npm run dev:client` | Inicia somente o frontend |
| `npm run dev:server` | Inicia somente a API |
| `npm run build` | Gera o tema noturno, valida o TypeScript e gera o frontend de produção |
| `npm run theme:dark` | Regenera `src/styles/dark.generated.css` a partir do CSS claro (rode depois de editar qualquer CSS) |
| `npm start` | Inicia a API |
| `npm test` | Executa a suíte de testes |
| `npm run desktop:prepare` | Gera o frontend e empacota a API para o Electron |
| `npm run desktop:package` | Gera os executáveis do Windows |

## Launcher de apresentação

No Windows, execute `Apresentar DeliveryDasQuebradas.cmd` para iniciar o ambiente de apresentação. Também é possível usar o launcher pelo terminal:

```bash
node launcher/painel.mjs
node launcher/painel.mjs --sem-navegador
```

## Aplicativo para Windows

Prepare e empacote a aplicação com:

```bash
npm run desktop:package
```

A janela do aplicativo usa uma barra de título no estilo do Windows 11 (`desktop/titlebar.html`): ícone e nome à esquerda, minimizar, maximizar/restaurar e fechar (vermelho ao passar o mouse) à direita, arraste pela barra e duplo clique para maximizar. Ela acompanha o tema claro/noite do sistema.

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
    pdv/                PDV: quadro, detalhe, formulário e hooks de pedidos
  pages/                páginas da aplicação
    dashboard/          partes do painel (menu lateral, conta, chat de IA, simulador)
  services/             cliente da API, sessão e feed de pedidos em tempo real
  styles/               CSS global: index.css define a ordem; um arquivo por tela (pdv.css, painel.css…) e base.css para o que é compartilhado
server/                 API Express
  auth/                 senha e sessão
  database/             repositório SQLite (coleções de documentos, índices, backup)
  routes/               endpoints HTTP
  services/             regras de negócio e integrações
data/                   banco local (deliverydq.db), dados iniciais em JSON e conta de demonstração
desktop/                arquivos usados pelo pacote Electron
launcher/               inicialização e ferramentas de apresentação
scripts/                rotinas de build e empacotamento
```

## Dados e segurança

Os dados ficam em um banco SQLite (`deliverydq.db`, dentro de `data/` ou da pasta indicada em `DELIVERYDQ_DATA_DIR`). Cada gravação é uma transação: entra inteira ou não entra, mesmo que o programa seja fechado no meio, e vários processos podem usar o mesmo banco sem se corromper.

- **Dados iniciais:** na primeira abertura, os arquivos `data/*.json` são importados automaticamente e permanecem como cópia. Para reimportar, apague `deliverydq.db`.
- **Cópia de segurança:** a cada dia de uso (conferido de hora em hora, para o PDV que fica aberto dias seguidos) o sistema guarda uma cópia consistente em `backups/deliverydq-AAAA-MM-DD.db`, mantendo as 7 mais recentes. Em **Conta → Cópias de segurança** dá para:
  - fazer uma cópia na hora (`backups/manual-…`, as 10 mais recentes) ou baixar o banco inteiro como arquivo `.db`;
  - escolher uma **pasta extra** (ex.: uma pasta do OneDrive ou do Google Drive), que recebe uma cópia a cada nova cópia: é o jeito de ter backup fora do computador sem pagar servidor;
  - **restaurar** uma cópia guardada ou um arquivo `.db` enviado. O arquivo é conferido antes (precisa ser uma cópia íntegra do Delivery das Quebradas), a troca é feita numa única transação e os dados de antes ficam em `backups/antes-de-restaurar-…`, para desfazer.

  Copiar e restaurar mexem nos dados de todas as lojas: funcionam no computador onde o sistema está instalado (app desktop) ou para administradores (`ADMIN_EMAILS`). Pedidos vindos da rede local, do proxy do Vite ou de um túnel (Cloudflare) de quem não é administrador recebem 403.
- **Escala:** o SQLite atende bem uma loja ou um conjunto pequeno de lojas num mesmo computador. Para várias instâncias do servidor em máquinas diferentes, migre para um banco de rede.

- **Contas e acesso:** senhas com scrypt; limite de tentativas no login, no cadastro e na recuperação de senha; "Esqueci minha senha" por e-mail (Resend, opcional) ou por link gerado pelo administrador em `/admin`; trocar a senha encerra as outras sessões.
- **Administração (`/admin`):** para os e-mails de `ADMIN_EMAILS`: lista de clientes, ativação e renovação manual de planos com data de vencimento e links de redefinição de senha.
- **Tempo de guarda (LGPD):** conversas do WhatsApp são apagadas depois de 6 meses (a loja escolhe 30 dias, 90 dias, 6 meses ou 1 ano em **Conta → Privacidade**), checkouts abandonados depois de 90 dias, rascunhos de pedido depois de 24 horas, e CPF digitado na conversa é mascarado depois de 24 horas. Pedidos e notas fiscais não são apagados por tempo; são anonimizados a pedido do cliente. Confira de hora em hora.
- **Termos e privacidade:** `/termos` e `/privacidade`, com os dados da empresa vindos das variáveis `VITE_EMPRESA_*` e `VITE_SUPORTE_*`.

Para colocar no ar, siga [docs/PUBLICAR-NO-SERVIDOR.md](docs/PUBLICAR-NO-SERVIDOR.md) ou, com Docker, [docs/DOCKER.md](docs/DOCKER.md). Para o cliente começar a usar, envie [docs/GUIA-DO-CLIENTE.md](docs/GUIA-DO-CLIENTE.md).

## Docker

```bash
cp .env.example .env
docker compose up -d --build     # teste local em http://localhost:3001
```

Em produção entram o proxy com HTTPS automático e, se quiser, o Postgres. O passo a passo, as cópias de segurança e a restauração estão em [docs/DOCKER.md](docs/DOCKER.md).

## Endereços das telas do painel

Cada tela do painel tem o seu endereço (`/dashboard?tela=pdv`, `?tela=cozinha`, `?tela=caixa`…): recarregar mantém a tela, o botão Voltar do navegador retorna à anterior e dá para salvar nos favoritos. A lista de módulos, com nome, grupo e endereço, fica em `src/pages/dashboard/moduleCatalog.ts`.

## Pedidos em tempo real

Pedidos do cardápio digital, do WhatsApp e do PDV compartilham a mesma numeração e ficam no servidor. O painel mantém uma conexão de eventos (`GET /api/storefront/events`) e busca os pedidos assim que algo muda; se a conexão cair, volta sozinho a consultar de tempos em tempos até reconectar.

Senhas são protegidas com `scrypt` e salt aleatório. Tokens das integrações são criptografados quando a chave correspondente está configurada. Nunca versione o arquivo `.env`, o `.session-secret` ou credenciais reais de serviços externos.

## Testes e build

Antes de publicar uma alteração, execute:

```bash
npm test
npm run build
```
