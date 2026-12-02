# Delivery das Quebradas — Módulo de logística e entregas

Prompt de trabalho, em fases. Execute **uma fase por vez**: só comece a próxima quando a anterior estiver pronta,
testada, publicada e validada pelo dono do projeto.

---

## 0. Regras gerais (valem para todas as fases)

- O Delivery das Quebradas (DDQ) é um marketplace de delivery que liga consumidores, lojas, entregadores
  independentes e a administração da plataforma.
- **Independência do MaisPedidos:** este projeto é separado do MaisPedidos / MaisPedidoAI. Não misture código,
  banco de dados, servidor, contêineres, domínio, nomes, identidade visual ou regras comerciais.
- **Antes de mudar qualquer coisa, leia o que já existe** e preserve o que funciona. Estenda os tipos, as rotas e
  as telas atuais; não crie versões paralelas do mesmo conceito.
- **Stack atual:** React + Vite + TypeScript no painel, Express no servidor, repositório de dados próprio
  (`readCollectionBy` / `mutateCollection`), testes unitários em Vitest e de ponta a ponta em Playwright, app
  desktop em Electron.
- **Toda regra de negócio fica numa função pura, com teste unitário:** cálculo de frete, verificação de cobertura,
  escolha de entregador, divisão de valores. A tela e a rota só chamam essas funções.
- **Cada fase termina com:** os testes unitários e os de ponta a ponta passando, o tema escuro conferido, o celular
  conferido (largura de 390 px, sem rolagem horizontal) e uma nota em `src/config/novidades.ts`, se o lojista
  perceber a mudança.
- **Textos da interface:** português do Brasil, frases curtas, no vocabulário do lojista e do entregador
  ("taxa de entrega", "repasse", "ficar online"), nunca no do sistema.
- **Dinheiro:** valores em centavos (inteiros) nas contas, arredondados uma única vez. Nunca use ponto flutuante
  para somar dinheiro.

### Glossário (use estes nomes em todo o código e nas telas)

| Termo | Significado |
|---|---|
| **Cobertura da loja** | Onde a loja aceita entregar: raio e regiões desenhadas. |
| **Disponibilidade de entregador** | Se existe, agora, um entregador elegível para levar o pedido. |
| **Entregador próprio** | Motoboy cadastrado por uma loja e que só atende a ela. |
| **Entregador da rede** | Entregador independente cadastrado na plataforma, que atende várias lojas. |
| **Oferta** | Convite enviado a um entregador da rede para fazer uma entrega, com prazo para responder. |
| **Frete** | O que o consumidor paga pela entrega. |
| **Repasse** | O que o entregador recebe pela entrega. |
| **Margem** | O que fica com a plataforma: frete − repasse − subsídios. |

**Regra central:** a cobertura da loja e a disponibilidade de entregador são coisas diferentes. Um cliente pode
estar dentro da área da loja sem haver entregador livre naquele momento. O sistema precisa mostrar as duas
situações separadamente e **nunca prometer uma entrega pela rede sem um entregador elegível**.

---

## O que já existe (ponto de partida)

- **Regiões de entrega** (`DeliveryZone` em `src/types/index.ts`; tela em
  `src/components/configuracoes/DeliveryAreasPanel.tsx`, aberta em Ajustes → Áreas de entrega): mapa, centro,
  raio em km, polígono desenhado (`points`), taxa, pedido mínimo, ativa/inativa e cor.
- **Entregadores próprios** (`Courier`; rotas em `server/routes/couriers.ts`; serviço em
  `server/services/couriers.ts`): nome, telefone, veículo, valor por entrega, ativo e link pessoal
  `/entregador/código` (`src/pages/CourierPage.tsx`) com a localização durante a entrega.
- **Gestor de pedidos:** atribuição do entregador no pedido aberto e aba **Em rota** com o mapa dos entregadores.

---

## Fase 1 — Completar a entrega própria

**Objetivo:** fechar a modalidade "a loja entrega com os próprios motoboys" e preparar os pedidos para a divisão
de valores.

1. **Raio máximo da loja:** um raio geral (km) além das regiões. O endereço fora do raio e fora de qualquer região
   ativa não é atendido, e a vitrine explica isso ao cliente com clareza.
2. **Prioridade entre regiões:** quando o endereço cai em mais de uma região (uma dentro da outra), vale a de
   maior prioridade; no empate, a menor área. Campo `priority` em `DeliveryZone`, editável na tela.
3. **Pedido mínimo por região:** já existe no tipo. Garanta que a vitrine e o servidor aplicam a regra e que a
   mensagem diz quanto falta.
4. **Histórico do entregador próprio:** na tela Entregadores, por entregador e por período: entregas feitas,
   tempo médio e total a pagar (com base no valor por entrega).
5. **Disponibilidade do entregador próprio:** marcar "disponível" ou "em folga" no dia; o gestor só sugere quem
   está disponível.
6. **Três valores no pedido:** acrescente ao pedido de entrega `deliveryFee` (frete), `courierPayout` (repasse)
   e `platformMargin` (margem), além de `deliveryMode: 'own' | 'network'`. Na entrega própria: repasse = valor por
   entrega do entregador e margem = 0. Pedidos antigos continuam válidos (campos opcionais).

**Pronto quando:** a cobertura (raio + regiões + prioridade + mínimo) tem testes que cobrem as bordas do polígono
e do raio; o lojista vê o histórico de cada motoboy; todo pedido novo de entrega grava os três valores.

---

## Fase 2 — Cadastro de entregadores da rede (sem pedidos ainda)

**Objetivo:** criar a base de entregadores independentes e a aprovação pela administração.

1. **Conta de entregador**, separada da conta de loja: cadastro por telefone (com código de confirmação) e senha.
   Uma pessoa pode ser entregador e dono de loja, com papéis distintos.
2. **Dados:** nome, CPF, data de nascimento, telefone, cidade de atuação, veículo (moto, bicicleta, carro, a pé)
   e placa quando houver.
3. **Documentos:** envio de fotos (documento com foto, CNH para moto e carro, selfie para conferência).
   Armazenamento privado: nunca em pasta pública, acesso só pelo admin, por link temporário. Siga o que for decidido
   na seção **Decisões pendentes**.
4. **Situação do cadastro:** `pendente` → `aprovado` | `recusado` (com motivo) | `suspenso`. O entregador vê a
   situação e o motivo.
5. **Painel do admin:** lista de cadastros pendentes, visualização dos documentos, aprovar, recusar ou suspender,
   com registro de quem fez e quando.
6. **Consentimento (LGPD):** termo de uso e de tratamento de dados aceito no cadastro, com data e versão guardadas.
   O entregador pode pedir a exclusão da conta.
7. **Separação:** entregadores da rede nunca aparecem na lista de entregadores próprios de uma loja, e vice-versa.

**Pronto quando:** um entregador consegue se cadastrar pelo celular, enviar documentos e ver a situação; o admin
aprova ou recusa; os arquivos não são acessíveis por URL pública (teste cobrindo isso).

---

## Fase 3 — Painel do entregador e distribuição das entregas

**Objetivo:** entregadores aprovados recebem ofertas e fazem entregas para qualquer loja que escolher a rede.

### 3.1 Painel do entregador (mobile-first)

- Botão **Ficar online / Ficar offline**.
- Localização atual, enviada **somente** enquanto está online ou com entrega em andamento, e só com a permissão do
  navegador. Ao ficar offline, o envio para.
- Ofertas recebidas (com retirada, destino aproximado, distância, repasse e contagem regressiva), entrega em
  andamento, ganhos do dia e acumulados e histórico.
- Fluxo da entrega: aceitar → cheguei na loja → retirei → cheguei no cliente → entreguei (com código de
  confirmação dito pelo cliente, opcional por loja).
- O endereço completo do cliente só aparece **depois** de aceitar a oferta.

### 3.2 Elegibilidade (função pura com testes)

Um entregador é elegível para um pedido quando: está aprovado e online; não tem outra entrega em andamento;
o veículo é compatível com a distância (limite configurável por veículo, por exemplo bicicleta até 4 km);
a última localização tem menos de 2 minutos; e está dentro da distância máxima até a loja (configurável).

### 3.3 Distribuição

1. A loja escolhe **Chamar entregador da rede** no pedido (ou isso acontece sozinho ao ficar pronto, se a loja
   ligar essa opção).
2. Antes de prometer qualquer coisa, o sistema conta os elegíveis. **Se não houver nenhum:** a loja vê
   "Nenhum entregador disponível agora", com as opções **Tentar de novo**, **Aguardar** (nova tentativa a cada
   X segundos) e **Entregar com motoboy próprio**. Nada indica que a entrega está garantida.
3. Ordena os elegíveis por tempo estimado até a loja (distância em linha reta corrigida por um fator de trânsito
   configurável; preparar para trocar por rota real depois).
4. Envia a oferta a **um entregador por vez** (o primeiro da lista), com prazo configurável (padrão 30 s).
5. Recusa ou fim do prazo: passa ao próximo. Quem recusou não recebe a mesma oferta de novo.
6. **Concorrência:** a aceitação é uma operação atômica no servidor (por exemplo, atualizar o pedido só se
   `courierId` estiver vazio e a oferta ainda estiver aberta). Dois aceites ao mesmo tempo: só um vence, o outro
   recebe "Esta entrega já foi aceita". Testes simulando aceites simultâneos.
7. Esgotou a lista: a loja é avisada e pode tentar de novo.
8. Tudo é registrado: ofertas enviadas, recusas, prazos vencidos e aceite (para auditoria e métricas).
9. **Não implementar** agrupamento de pedidos agora, mas guardar os dados de forma que isso seja possível depois.

### 3.4 Avisos em tempo real

Use o canal em tempo real que o projeto já tiver; se não houver, comece com consulta periódica curta no painel do
entregador aberto. Notificação com a tela fechada (push) é limitada no navegador, principalmente no iPhone:
registre isso como limitação conhecida e não prometa ao entregador o que o navegador não entrega.

**Pronto quando:** um teste de ponta a ponta cobre loja chama → entregador A recusa → entregador B aceita →
entrega concluída; o teste de concorrência garante um único vencedor; a loja sem entregador elegível vê a mensagem
correta.

---

## Fase 4 — Frete, repasse, margem e pagamento dos entregadores

**Objetivo:** configurar os valores e fechar as contas com os entregadores da rede.

### 4.1 Configuração no admin (por cidade)

- **Frete ao consumidor:** valor base + valor por km acima de uma distância incluída; arredondamento; frete mínimo.
- **Repasse ao entregador:** base + por km; adicional noturno, de chuva ou de pico (liga e desliga pelo admin);
  repasse mínimo garantido.
- **Margem:** calculada (frete − repasse), com alerta quando ficar negativa.
- **Campanhas de frete:** frete grátis ou com desconto, por período, região ou loja. Toda campanha define **quem
  paga a diferença**: a plataforma, a loja ou meio a meio. **O repasse do entregador nunca diminui por causa de
  uma promoção.**
- **Gorjeta** (opcional, se o checkout permitir): 100% para o entregador, fora da margem.
- Mudanças de configuração valem só para pedidos novos. Cada pedido guarda uma cópia dos valores usados.

### 4.2 Divisão dos valores (função pura com testes)

`dividirFrete({ distanciaKm, cidade, campanha, horario })` devolve frete cobrado, repasse, subsídio da plataforma,
subsídio da loja e margem. Os testes cobrem frete grátis, campanha paga pela loja, adicional noturno, margem
negativa e arredondamento.

### 4.3 Ganhos e repasses do entregador

- Extrato por entrega: data, loja, distância, repasse, adicionais e gorjeta.
- Fechamento por período (conforme a decisão de pagamento), com situação `aberto` → `fechado` → `pago`.
- Admin: lista de fechamentos, exportação (CSV) e marcar como pago, com comprovante. O pagamento em si segue a
  decisão da seção **Decisões pendentes**.

**Pronto quando:** todo pedido da rede tem os valores congelados; o extrato do entregador bate com o fechamento;
uma promoção nunca reduz o repasse (teste).

---

## Fase 5 — Futuro (não implementar agora)

Deixe só os pontos de extensão (interfaces e campos), sem lógica:

- **Agrupamento de pedidos** próximos para o mesmo entregador.
- **Operadores logísticos externos:** uma interface `OperadorLogistico` (cotar, solicitar, cancelar, acompanhar)
  para integrar empresas de entrega com API oficial e contrato comercial. O iFood não oferece hoje a própria frota
  para pedidos de outras plataformas, então nenhuma integração com ele entra aqui.
- **App instalado para o entregador**, para notificações com a tela fechada e localização em segundo plano.
- **Rota real** (tempo de trânsito) no lugar da estimativa em linha reta.
- **Avaliação** do entregador pela loja e pelo cliente.

---

## Decisões pendentes (responder antes das fases 2, 3 e 4)

1. **Pagamento dos entregadores da rede**
   - Quem paga o entregador: a plataforma (recebe o frete e repassa) ou a loja (paga direto)?
   - De quanto em quanto tempo: por dia, por semana ou sob pedido (com valor mínimo)?
   - Por qual meio: Pix manual feito pelo admin, ou automático por um intermediador de pagamentos?
   - Se o dinheiro passar pela plataforma: como será a parte fiscal (nota de serviço, MEI do entregador,
     contrato de intermediação)? Recomenda-se ouvir um contador.
2. **Documentos dos entregadores**
   - Quais documentos são obrigatórios para cada veículo (documento com foto, CNH, documento do veículo,
     selfie, antecedentes criminais)?
   - Onde ficam guardados (o próprio servidor, com criptografia, ou um armazenamento externo privado)?
   - Por quanto tempo são guardados depois que o entregador sai, e quem pode vê-los?
   - Texto do termo de consentimento (LGPD).
3. **Responsabilidades**
   - Pedido extraviado ou não entregue: quem reembolsa o cliente, e se o valor é descontado do entregador.
   - Cancelamento depois que o entregador saiu da loja: o entregador recebe pela corrida?
