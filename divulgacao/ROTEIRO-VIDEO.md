# Roteiro do vídeo de apresentação

**Situação:** aprovado e produzido em 06/11/2026. Por enquanto, termina sem chamada, a pedido do usuário.

- **Duração:** 45 segundos.
- **Formato:** 1920 × 1080 e versão vertical 1080 × 1920.
- **Idioma:** português do Brasil, com todo o texto na tela, para funcionar sem som.
- **Mensagem:** "Pedidos, clientes e IA no mesmo sistema."

## Cenas

| #   | Tempo   | Bloco         | O que aparece                                                                       | Texto na tela                                                  | Transição                 |
| --- | ------- | ------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------- |
| 1   | 0–4 s   | Impacto       | Fundo `#101010`. As três linhas de velocidade da logo correm e o símbolo real surge. | **MaisPedidos**                                               | Corte seco                |
| 2   | 4–9 s   | Contexto      | Só tipografia, uma linha por vez, sem imagem de banco.                              | "Pedido em um lugar. Cliente em outro. Caixa em outro."        | Passagem curta de luz     |
| 3   | 9–17 s  | PDV | **Gravação real:** pedidos avançam de etapa no quadro. | "Balcão, delivery e mesa **num quadro só**." | Corte seco |
| 4   | 17–23 s | Cardápio      | **Gravação real:** pedido feito no cardápio digital aparece na tela da cozinha.     | "Do cardápio à cozinha, **em tempo real**."                    | A tela desliza            |
| 5   | 23–30 s | CRM           | **Gravação real:** ficha do cliente e funil, com "Recorrente" e "Em risco".         | "Saiba **quem voltou** e quem está sumindo."                   | Corte seco                |
| 6a  | 30–34 s | Diagnóstico | **Gravação real:** gargalo e notas por área. É calculado por regras, não por IA. | "Um diagnóstico com **os dados da sua loja**." | Corte seco |
| 6b  | 34–38 s | IA | **Tela real:** a conversa do Leo, sem resposta, porque a gravação não tem chave de IA. | "E **IA** para ajudar nas vendas." | Corte seco |
| 7   | 38–45 s | Chamada final | Símbolo, nome e a chamada. Fica parado pelo menos 3 s.                              | "PDV, CRM e IA no mesmo sistema." A chamada entra com `--cta` (decisão 3)    | Fim em `#101010`          |

**Narração:** nenhuma. **Música:** trilha original composta por código em `scripts/compor-musica.cjs`, a 120 BPM, com golpes nas trocas de cena. O usuário pediu música ligada a marketing, vendas e negócios. Para trocar a faixa, use `--musica arquivo` na exportação.

Toda tela com dados de exemplo leva o selo "Dados de demonstração".

### Versão com WhatsApp

A cena 6 tem uma alternativa mais forte: a IA anotando um pedido em uma conversa de verdade no WhatsApp, até a comanda sair. Ela só entra depois de o `docs/ROTEIRO-DE-TESTES-REAIS.md` passar com a Meta real, e com o número da própria loja de teste.

## O que pode ser divulgado

Conferido no código e nas telas em 06/11/2026.

| Recurso                                         | Situação                                                   | No vídeo?           |
| ----------------------------------------------- | ---------------------------------------------------------- | ------------------- |
| PDV e cardápio digital                          | Funcionando, com testes automatizados de navegador         | **Sim**             |
| Cozinha (KDS)                                   | Fluxo conferido na gravação: o pedido chega sem recarregar | **Sim** |
| Clientes e funil de relacionamento (CRM)        | Tela real; funil montado a partir dos pedidos              | **Sim**             |
| Diagnóstico e Delivery Score                    | Tela real, com notas calculadas dos dados cadastrados      | **Sim**, sem elogiar a nota |
| Leo, Lia e Bruno                                | Respondem de verdade, com chave de IA configurada          | **Sim**, só tela real; resposta só quando houver chave |
| Atendente de IA no WhatsApp e anotação de pedido | Pronto no código; ainda não testado com a Meta real       | **Não por enquanto** |
| Pix automático (Asaas)                          | Pronto no código; ainda não testado com o Asaas real       | **Não por enquanto** |
| Comanda automática                              | Pronta no código; ainda não testada em impressora física   | **Não por enquanto** |
| Bia, Nina, Max e Dante                          | A tela mostra "Em preparação"                              | **Não**             |
| "7 agentes de IA"                               | Só 3 respondem hoje                                        | **Não citar**       |
| Gráfico "Desempenho das campanhas" dos agentes  | Barras decorativas, sem dados                              | **Não mostrar**     |
| Mock da página inicial (score 67, pedido #1843) | Ilustração, não é tela real                                | **Não mostrar**     |
| iFood e notas fiscais                           | Não conferi o funcionamento com os serviços reais          | **Não por enquanto** |
| Marketing e tráfego pago                        | Serviço à parte; fora do tempo deste vídeo                 | Só em outra peça    |
| Números de resultado e depoimentos              | Não há fonte                                               | **Não**             |

## Decisões

1. **Telas:** o usuário escolheu aplicar a identidade verde e preta no próprio sistema, e as telas foram gravadas de novo depois disso.
2. **Nome:** "MaisPedidos", como no briefing e na logo do sistema. Nome confirmado pelo usuário em 06/11/2026.
3. **Chamada final:** nenhuma por enquanto, a pedido do usuário. Quando houver destino, use `--cta`. Se citar o teste grátis, a frase precisa ser "Teste o plano CRM grátis por 14 dias", porque esse plano não inclui o Atendente de IA.
4. **Música:** trilha original feita por código.
5. **Dados:** conta temporária com nomes "Exemplo" e o selo "Dados de demonstração". As datas antigas vêm de um relógio deslocado só no servidor temporário.
6. **Leo:** sem chave de IA, a cena mostra só a apresentação real dele. Quando houver chave, grave a resposta real.

## Logo

Não existe arquivo vetorial da logo completa. O símbolo em `public/favicon.svg` é vetorial e é o que o vídeo usa. O nome é texto em Bricolage Grotesque, com "Pedido" em verde, seguindo `public/og-default.png`.

## Como conferir antes de entregar

- Um quadro do meio de cada cena, comparado com `MOTION.md`.
- Nenhum texto cortado, e tudo legível no tamanho de um celular.
- Nenhum número que não tenha saído de uma tela gravada, nem `localhost` ou dado pessoal visível.
- Conferência do arquivo final com FFprobe: formato, duração e resolução.
