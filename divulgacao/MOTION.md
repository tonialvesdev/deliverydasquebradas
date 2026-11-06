# MOTION.md — MaisPedidos

Leia inteiro antes de desenhar, gerar ou animar qualquer peça de divulgação.

**Origem deste arquivo.** Ainda não há quadros de referência em `divulgacao/examples/`. As regras vêm do briefing do usuário. O que o briefing não definiu está marcado como **PROPOSTA** (valor inicial, a confirmar no primeiro corte) ou **ASK ME** (perguntar antes de decidir).

## 1. Cores

| Hex       | Para que serve                                                       |
| --------- | -------------------------------------------------------------------- |
| `#101010` | Fundo predominante.                                                  |
| `#1B1B1B` | Painéis, molduras das telas e superfícies.                           |
| `#FFFFFF` | Títulos e textos.                                                    |
| `#C5FC14` | Destaque: uma palavra, um indicador, a chamada para ação, os brilhos. |
| `#A3D60B` | Detalhes e variações. Nunca substitui a cor principal.               |

Regras de uso:

- Texto sobre verde é sempre `#101010` (contraste 15,7:1). **Branco sobre verde é proibido** (1,2:1).
- `#C5FC14` sobre `#101010` e branco sobre `#1B1B1B` passam com folga (15,7:1 e 17,2:1).
- Se houver outro arquivo mais exato da logo, a amostra dele prevalece sobre os códigos desta tabela.
- **Telas do sistema:** usam a mesma identidade, verde-limão e grafite. Vermelho, âmbar e verde de status continuam nas etapas de pedido, porque indicam situação. A tela nunca é recolorida na edição: se a cor precisar mudar, muda no sistema, e a gravação é refeita.

## 2. Fontes e tamanhos

- **Títulos:** Bricolage Grotesque, peso 800. **Texto de apoio:** Manrope, peso 500. São as fontes do sistema. ASK ME: confirmar, pois o briefing não nomeou fontes.
- **PROPOSTA, em 1920 × 1080:** título principal 120 px, frase de cena 72 px, apoio 36 px. Nada abaixo de 28 px.
- **PROPOSTA, em 1080 × 1920:** título principal 110 px, frase de cena 72 px, apoio 40 px. Texto só dentro da área segura definida na skill `reel-export`.
- No máximo uma frase curta por cena. Tem que dar para ler no celular, sem som.

## 3. Tempo

Todos os valores são **PROPOSTA**.

- **Entrada:** 0,4 a 0,6 s. Texto sobe de 24 px com opacidade. Tela entra com leve aproximação.
- **Permanência:** pelo menos 1,5 s depois de entrar, e 3 s na chamada final.
- **Saída:** 0,3 s, sempre mais rápida que a entrada.
- **Troca de cena:** corte seco ou passagem curta com luz verde. Um elemento por vez, com 0,1 s entre eles.

## 4. Movimento

- **Quadros:** 30 fps. Cada quadro é calculado a partir do tempo, para a exportação ser exata.
- **Curva (PROPOSTA):** `cubic-bezier(0.16, 1, 0.3, 1)` nas entradas e `ease-in` nas saídas. Sem elástico e sem quique.
- **Câmera nas telas:** aproximação lenta de até 6% e perspectiva de até 8°. A profundidade vem daí. Objeto 3D só com aprovação, e nunca no lugar do produto.
- **Interfaces reais em primeiro plano:** gravação da tela ou captura. Destaque com aproximação e com um contorno verde em volta da área, sem cobrir o conteúdo.
- **Dados animados:** só o que veio da tela gravada, sem alterar nenhum valor.
- **Texto digitado:** só dentro de um campo do próprio sistema.

## 5. Textura e acabamento

- SaaS premium: fundo escuro limpo, molduras `#1B1B1B`, bordas finas e sombra suave.
- **Brilho verde discreto:** um por cena no máximo, atrás do elemento principal e nunca sobre texto.
- Telas com selo pequeno **"Dados de demonstração"** quando os dados não forem de uma loja real.
- **Som:** trilha eletrônica corporativa a 120 BPM, com golpes nas trocas de cena e cerca de -14 LUFS. Sem narração.

## 6. O que nunca fazer

1. Recolorir, inventar ou simular uma tela do sistema, ou mostrar número que não saiu dela.
2. Alterar a logo ou colocar azul, ciano ou turquesa como cor da marca.
3. Usar robôs, cérebros digitais, circuitos ou chuva de partículas para representar a IA.
4. Exagerar no neon a ponto de atrapalhar a leitura, ou colocar brilho sobre o texto.
5. Mostrar dado pessoal, credencial, endereço `localhost` ou recurso marcado como "Em preparação".

## 7. Exemplo bem-feito (PROPOSTA)

Oito segundos, 1920 × 1080, da cena do PDV:

1. **0,0 s.** Fundo `#101010`. A gravação real do quadro de pedidos entra em moldura `#1B1B1B`, com 8° de perspectiva e um brilho verde discreto atrás.
2. **0,6 s.** A frase "Balcão, delivery e mesa num quadro só." sobe no canto inferior, em branco, com "num quadro só" em `#C5FC14`.
3. **1,5 a 6,5 s.** A câmera aproxima 6% enquanto, na gravação, um pedido real passa de etapa. O selo "Dados de demonstração" fica visível.
4. **6,5 s.** A frase sai em 0,3 s.
5. **7,0 s.** Corte seco para a cena seguinte.
