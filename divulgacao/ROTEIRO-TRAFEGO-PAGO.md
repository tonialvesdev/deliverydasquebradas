# Roteiro: demonstração para tráfego pago (deliverys)

**Situação:** aprovado pelo usuário em 28/11/2026. Link: maispedidoai.tech. Formatos: 9:16, 4:5 e 16:9.

- **Público:** donos de delivery (pizzaria, hamburgueria, lanchonete, restaurante).
- **Duração:** 30 segundos.
- **Formatos:** vertical 1080 × 1920 (Reels, Stories e TikTok, o principal), 1080 × 1350 (feed) e 1920 × 1080 (YouTube e site).
- **Legendas:** em português do Brasil, gravadas na imagem, uma frase curta por cena, legíveis sem som. Também sai um arquivo `.srt` para subir no Meta Ads.
- **Som:** a trilha original do projeto (120 BPM), sem narração.
- **Telas:** gravação nova da versão atual (visual Comanda), na conta de demonstração, com o selo "Dados de demonstração".
- **Mensagem:** "Seu delivery organizado: do pedido ao cliente que volta."

## Cenas

| #   | Tempo   | O que aparece                                                                                      | Legenda na tela                                       |
| --- | ------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| 1   | 0–3 s   | Gancho, só tipografia sobre fundo `#101010`.                                                       | "Seu delivery ainda **perde pedido** no WhatsApp?"    |
| 2   | 3–8 s   | **Gravação real:** cliente monta o pedido no cardápio digital, no celular.                         | "Seu cliente pede **sozinho** no cardápio digital."   |
| 3   | 8–13 s  | **Gravação real:** o pedido chega e avança de etapa no quadro do PDV.                              | "Todos os pedidos **num quadro só**."                 |
| 4   | 13–17 s | **Gravação real:** a tela da cozinha recebe o pedido sem recarregar.                               | "A cozinha recebe **na hora**."                       |
| 5   | 17–21 s | **Gravação real:** entregador escolhido no pedido.                                                 | "Entrega com **entregador definido** em cada pedido." |
| 6   | 21–26 s | **Gravação real:** CRM com a pizza das etapas, as barras de dias sem pedir e "Chamar no WhatsApp". | "Saiba **quem sumiu** e chame de volta."              |
| 7   | 26–30 s | Símbolo, nome e chamada, parada por 3 s.                                                           | "MaisPedidos. **Fale com um consultor.**" + link       |

## Fora deste vídeo (regra de não divulgar o que não está pronto)

- Atendente de IA no WhatsApp (desligado), Pix online (escondido até o gateway), iFood e 99Food (sem teste real), notas fiscais.
- Respostas das IAs (produção sem chave de IA).
- Números de resultado, depoimentos e preços.

## Decisões pendentes

1. Aprovar o roteiro (ou pedir mudanças).
2. Link da chamada: `maispedidoai.tech`?
3. Frase "Fale com um consultor" (o cadastro é pelo consultor; trocado em 29/11/2026).

## Peças estáticas (pedido do usuário em 28/11/2026)

Sete imagens, cada uma com uma tela real, a frase de venda, o selo "Dados de demonstração" e a chamada "Fale com um consultor. maispedidoai.tech". Saem em feed (1080 × 1350) e story (1080 × 1920).

| #   | Peça                    | Frase                                                    |
| --- | ----------------------- | -------------------------------------------------------- |
| 1   | Cardápio digital        | "Seu cardápio digital, **pronto para vender.**"          |
| 2   | PDV                     | "Balcão, delivery e mesa **num quadro só.**"             |
| 3   | Cozinha                 | "A cozinha vê o pedido **na hora.**"                     |
| 4   | Entregador              | "Cada entrega com **o entregador certo.**"               |
| 5   | CRM, dias sem pedir     | "Saiba **quem sumiu** antes de perder o cliente."        |
| 6   | CRM, chamar no WhatsApp | "Cliente parado? **Um toque** e você chama no WhatsApp." |
| 7   | Acompanhamento          | "Seu cliente **acompanha o pedido** sem precisar ligar." |

## Como produzir de novo

```bash
npm run build && npm run build:server
node divulgacao/scripts/gravar-trafego.cjs            # grava as telas em video/clipes-trafego
node divulgacao/scripts/compor-musica-trafego.cjs     # trilha de 30 s em saida/trilha-trafego.wav
node divulgacao/scripts/exportar-trafego.cjs --formato vertical --destino "E:\VídeosComerciais"
node divulgacao/scripts/exportar-trafego.cjs --formato feed --destino "E:\VídeosComerciais"
node divulgacao/scripts/exportar-trafego.cjs --formato wide --destino "E:\VídeosComerciais"
node divulgacao/scripts/exportar-trafego.cjs --posts --destino "E:\VídeosComerciais"
```

Para conferir antes, use `--amostras 1.5,11,22.5` (quadros soltos em `saida/amostras-trafego-<formato>`).

Cuidados no enquadramento, porque o servidor de gravação não tem WhatsApp nem área de entrega:

- A faixa de status do PDV ("Sem área", "Desconectado") fica fora do quadro.
- Na cena do entregador, os quadros do aviso de WhatsApp desligado são pulados.
- No CRM, o corte fica abaixo do botão "Lançar vendas do 99Food ou iFood" e dos filtros de Instagram e Facebook, que ainda não estão liberados para divulgação.
