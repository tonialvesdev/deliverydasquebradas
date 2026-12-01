# Modernização do Delivery das Quebradas — registro do trabalho

Registro do que foi diagnosticado, do que foi feito e do que ficou pendente na modernização de
novembro de 2026 (visual, menus, desempenho, correções e Docker). Uma etapa só entra como concluída
depois de conferida com os testes ou com a varredura das telas.

## Diagnóstico inicial (antes de qualquer alteração)

Medido no build de produção, com pasta de dados temporária e a conta de demonstração:

| Área | Situação encontrada |
| --- | --- |
| Estabilidade | 182 telas percorridas (390, 768, 1366 e 1920 px; temas claro e noite): nenhum erro de console, nenhuma resposta HTTP de erro, nenhuma rolagem horizontal. Criar pedido pelo PDV funcionou. |
| Testes | 692 de 693 passavam. O que falhava (`server/services/automations.test.ts`) dependia do relógio real e passou a quebrar em 09/11/2026. |
| Hooks do React | Nenhuma violação das regras de hooks; 10 avisos de dependências, revisados um a um (nenhum era defeito). |
| Navegação | Os 36 módulos dividiam a URL `/dashboard`: F5 no PDV voltava para o Início e o botão Voltar saía do painel. Todas as abas tinham o título "Delivery das Quebradas". O menu lateral e a barra superior rolavam para fora da tela em páginas longas. |
| Menus | A mesma tela aparecia com até quatro nomes (PDV, Pedidos (PDV), Pedidos e salão, Central de pedidos). O Início agrupava os módulos em 7 grupos e o menu lateral em 5, com divisões diferentes. |
| Visual | Títulos de 21 a 54 px conforme a tela; cabeçalho consumindo cerca de 280 px antes do quadro do PDV; 444 `<button>` escritos à mão contra 10 usos do componente `Button`; 352 cores literais e 143 sombras diferentes no CSS. |
| Acessibilidade | Cerca de 1.400 textos por varredura abaixo de 4,5:1 no tema claro, quase todos por meia dúzia de cinzas repetidos. No cardápio público, os botões "Continuar" e "Fazer pedido" tinham texto branco sobre o verde da marca (1,2:1), nos dois temas. |
| Desempenho | Primeira visita ao cardápio público: 1.016 KB. O Leaflet (mapa) e o React DOM saíam no mesmo arquivo de 294 KB, baixado em todas as páginas; o CSS é um arquivo único de 553 KB; as fontes vinham do Google Fonts (bloqueio de pintura e falha sem internet). |
| Banco | O isolamento por loja existe (`businessId` em cada documento), mas cada gravação carrega a coleção inteira, de todas as lojas. |
| Docker | Nenhum arquivo Docker no projeto. |

## Etapas concluídas

### 1. Correções de base

- **Teste que vencia com o tempo:** `server/services/automations.test.ts` fixa o relógio do teste em
  vez de depender da data de hoje. Nenhuma regra de produção foi alterada.
- **Empacotamento:** `vite.config.ts` usa `codeSplitting` com prioridade. O React saiu do arquivo do
  mapa; o Leaflet (154 KB) e o CSS dele só são baixados na tela de áreas de entrega.
- **Fontes próprias:** Manrope e Bricolage Grotesque são servidas pelo sistema (`src/assets/fonts`,
  `src/styles/fontes.css`), com as licenças OFL. A CSP deixou de liberar o Google Fonts.
- **Botões ilegíveis:** texto branco sobre verde corrigido no cardápio público (carrinho, finalizar
  pedido, avaliação, acompanhamento) e no gestor de cardápio (salvar item, diálogos, dias da programação).
- **Leitura por índice:** o estabelecimento do usuário (`currentBusiness`), o painel e a conta deixaram
  de ler a lista inteira de usuários e de lojas a cada requisição.
- **Segredo de sessão:** a pasta do arquivo é criada quando não existe (antes a gravação falhava em
  silêncio numa pasta de dados nova e as sessões caíam a cada reinício).

### 2. Navegação e menus

- **Uma lista só de módulos** (`src/pages/dashboard/moduleCatalog.ts`): o mesmo nome e o mesmo grupo
  no Início, no menu lateral, na busca (Ctrl+K) e no título da aba. Cinco grupos, do que se usa todo
  dia para o que se configura uma vez: Operação, Cardápio e vendas, Clientes, Análises e IA, Configurações.
- **Nomes curtos:** PDV, Cozinha, Caixa, Agendados, Cardápio, Estoque, Promoções, Campanhas, Automações,
  Horários, Mesas, Pagamentos, Avisos ao cliente, Atividades, Conta. A busca continua achando pelos
  nomes antigos ("gestor de cardápio", "ficha técnica", "kds").
- **Nenhum módulo foi removido.** Visão geral, Diagnóstico e Equipe de IA saíram do topo do menu e
  foram para o grupo Análises e IA; Configurações começa recolhido para quem nunca mexeu nos grupos.
- **Cada tela com o seu endereço** (`/dashboard?tela=pdv`, `src/pages/dashboard/dashboardView.ts`):
  F5 mantém a tela, o botão Voltar do navegador retorna à tela anterior e dá para salvar o PDV ou a
  Cozinha nos favoritos. Cada tela tem o seu título de aba.
- **Botão do menu na barra superior** no celular, igual em todas as telas (antes só existia no Início).

### 3. Visual

- **Casca do painel** (`src/styles/casca.css`): sem a moldura de janela desenhada nem a margem em volta;
  barra superior com loja / tela, situação real da conexão (Online / Sem internet), tema e avisos; menu
  lateral e barra superior fixos enquanto o conteúdo rola.
- **Um tamanho de título por nível** (`--fs-title`, 28 px; 24 px no celular) em todas as telas.
- **Início:** primeiro o que está acontecendo na loja (pedidos aguardando, em preparo, carrinhos
  abandonados, clientes em risco, estoque baixo), depois os módulos em cartões compactos. O selo
  "Disponível", repetido em todos os cartões, saiu; só aparece selo no que foge do normal.
- **PDV:** título, busca e "Novo pedido" na mesma linha; num monitor de 1366 x 768 o quadro começa
  147 px mais alto e as colunas usam a altura inteira da tela. O nome do cliente não some mais do
  cartão nas colunas estreitas.
- **Aviso de novo pedido** dentro da barra superior, numa linha: não cobre mais os botões da tela.
- **Visão geral:** o cartão da nota mostra a maior oportunidade no espaço que ficava vazio; o título
  do período não quebra mais em duas linhas.
- **Contraste:** 80 cores de texto com contraste insuficiente passaram a usar o token de texto de
  apoio; rótulos em caixa alta viraram texto normal; alvos de toque de 44 px no menu do celular.
- O tema noite continua sendo gerado a partir do claro (`npm run theme:dark`).

### 4. Docker

- `Dockerfile` (duas etapas, usuário sem privilégios, verificação de saúde), `compose.yaml`,
  `compose.override.yaml` (teste local), `compose.prod.yaml` (Caddy com HTTPS automático),
  `compose.postgres.yaml` (opcional), `docker/Caddyfile`, `.dockerignore` e o guia `docs/DOCKER.md`.
- A migração do SQLite para o Postgres também sai empacotada (`dist-server/migrar-postgres.cjs`),
  para rodar dentro do contêiner.
- **Validado com Docker só no ambiente local.** O que a imagem executa foi conferido sem Docker (11
  conferências: sobe sem `node_modules`, saúde, interface, cabeçalhos, conta, persistência, sessão
  depois de reiniciar, cópia diária). Em 12/11/2026 a imagem foi construída e o `docker compose up`
  local subiu saudável. A produção (`compose.prod.yaml`, HTTPS) e o Postgres ainda precisam ser rodados.

## Recomendação: aplicação compartilhada ou uma instância por loja

**Recomendação: manter a aplicação compartilhada (Modelo A), que é o que o sistema já é**, e tratar a
instância isolada (Modelo B) como oferta para o cliente que exigir, não como padrão.

O Delivery das Quebradas já nasceu compartilhado: cada documento carrega o `businessId`, o servidor resolve a
loja pelo usuário da sessão em cada rota, há administração central (`/admin`), cobrança de planos e
período de teste. O app desktop no modo "só neste computador" já é, na prática, uma instância isolada.

| Critério | A — compartilhada | B — uma instância por loja |
| --- | --- | --- |
| Custo de infraestrutura | Um servidor para todas as lojas; custo por loja cai com o crescimento | Um contêiner (e um banco) por loja; cerca de 150 a 300 MB de memória parados por loja |
| Isolamento dos dados | Lógico, feito no código (filtro por loja); um erro numa rota pode vazar dados | Físico; um erro não atravessa lojas |
| Manutenção e atualização | Uma atualização vale para todos, na hora | Uma atualização por instância; exige automação e controle de versão por cliente |
| Cópias de segurança | Uma cópia cobre todos; restaurar uma loja só exige ferramenta própria | Cópia e restauração por loja, simples e independentes |
| Escalabilidade | Limitada hoje pelo modelo de gravação (ver abaixo) | Cada loja tem o seu limite; cresce somando servidores |
| Operação | Simples: um sistema, um domínio, um monitor | Complexa: domínios, certificados, webhooks e monitoramento por loja |
| Integrações (WhatsApp, Meta, iFood, Mercado Pago) | Um aplicativo e um webhook para todas as lojas, como já está | Um endereço de webhook por loja, ou um roteador na frente |

**O limite real do Modelo A hoje não é o Docker, é o modelo de gravação.** Cada gravação
(`mutateCollection`) lê a coleção inteira, de todas as lojas, dentro de uma transação que bloqueia as
outras gravações daquela coleção. Com poucas lojas isso não aparece; com dezenas de lojas ativas e
meses de pedidos, criar um pedido passa a custar proporcionalmente ao total de pedidos de todas as lojas.

**Plano proposto (não executado; depende de aprovação):**

1. *Medir antes.* Teste de carga com dados gerados (10, 50 e 200 lojas) para achar o ponto em que o
   tempo de criar um pedido passa de 200 ms. Sem risco, não muda nada no sistema.
2. *Operações por documento.* Acrescentar ao repositório `insertOne`, `updateOne` e `deleteOne` (por
   `id`, com a loja conferida) e migrar primeiro as coleções que mais crescem: pedidos, mensagens do
   WhatsApp, registro de envios. As demais continuam como estão. Risco médio: mexe em rotas de pedido;
   exige testes de concorrência nos dois bancos.
3. *Arquivar o que é histórico.* Pedidos finalizados há mais de N meses saem da coleção ativa.
4. *Só então* avaliar particionar por loja ou oferecer instância dedicada como plano superior.

Impacto se nada for feito: nenhum agora. O sistema atende bem o estágio atual; o plano é para não ser
surpreendido quando a base crescer.

## Pendências

- **Rodar o Docker de verdade** (seção "Conferir depois de subir" de `docs/DOCKER.md`).
- **Remover a pasta antiga do projeto no C:** o projeto foi copiado para `E:Delivery das Quebradas` (cópia conferida) e o atalho da área de trabalho já aponta para lá. A pasta antiga só pode ser apagada com o VS Code fechado.
- **CSS único de 553 KB:** dividir por rota exige reorganizar a cascata (as regras de acabamento vêm
  depois das telas). Ficou como plano, com ganho estimado de 60 a 70 KB comprimidos no cardápio público.
- **Fotos do cardápio dentro do banco** (em base64): pesam nas respostas e não usam cache do navegador.
  Mover para arquivos é mudança estrutural; não foi feita.
- **Componentes compartilhados:** os 444 botões e os 15 diálogos escritos à mão continuam; a
  unificação visual foi feita por CSS. Extrair `Dialog`, `ConfirmDialog` e `ModuleHeader` é o próximo passo.
- **Sessão no `localStorage`:** funciona e a CSP reduz o risco, mas um cookie `httpOnly` seria mais
  robusto. Mudança de autenticação; não foi feita.
- **`engines` do `package.json`** diz Node 22.5 ou mais novo; o módulo `node:sqlite` só dispensa a
  opção experimental a partir do 22.13. A imagem Docker fixa 22.23.
