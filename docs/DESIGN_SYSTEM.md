# Padrão visual do Delivery das Quebradas

Vale para o **gestor de pedidos**, o **app do entregador** e (depois) a **Central**. O marketplace do cliente terá
o próprio estudo (referências iFood/99). Nada daqui vale para o MaisPedidos.

## Marca e tipografia
- Cores da marca: preto `#17130e`, amarelo `#fcbe14`, laranja `#e8571c`, vermelho `#e5392d`.
- Fonte: **Inter**, pesada. Títulos e números em 800; rótulos em 700; texto corrido em 400–600.
  Números com `font-variant-numeric: tabular-nums`.

## Superfícies
- Fundo da página em papel (`#f7f5f2`), cartões brancos com borda `#efe9e1` e sombra suave.
- Raios: cartões 14–16px, painéis 18–20px, pílulas e chaves 999px.
- Nada de caixa dentro de caixa: seções de um painel são separadas por linhas finas.

## Pílulas (selos)
| Tom | Fundo | Texto | Uso |
| --- | --- | --- | --- |
| Vermelho cheio | `#e5392d` | branco | urgente (atrasado, sem localização, nova entrega) |
| Vermelho claro | `#fde9e7` | `#c81e1e` | cancelado, alerta leve |
| Amarelo | `#fff1c7` | `#7a4e00` | esperando (sem entregador, mensagem nova, cobrar) |
| Verde | `#def3e6` | `#1a7a42` | ok (localização ativa, em rota, concluído) |
| Escuro | `#17130e` | `#fcbe14` | destaque (cliente fiel, etapa atual) |
| Neutro | `#f2efea` | texto | informação (preparo, distância) |

## Componentes
- **Farol (topo):** avatar redondo com iniciais (preto com letras amarelas), nome em 800, linha de situação com
  ponto verde, e as pílulas do que pede atenção. Gestor: `.gestor-farol`. Entregador: `.trb-farol`.
- **Abas:** contêiner em pílula branco; a aba ativa é preta com texto branco (à noite, amarela com texto preto).
- **Chaves:** pílula branca com rótulo e switch verde (`.gestor-chave`).
- **Botão principal:** amarelo, texto preto em 800, raio 14–16px. **Secundário:** branco com borda.
  **Perigo:** branco com borda `#f0a89f` e texto vermelho.
- **Cartão de pedido:** número grande, tempo no canto, linhas com ícone, barra de prazo, total em 800 e selo da
  etapa. A ação aparece ao passar o mouse; em tela de toque fica sempre visível.

## Escuro / noite
- Gestor e Central: o tema escuro é gerado (`npm run theme:dark`); ajustes à mão em `src/styles/painel-noite.css`.
- Entregador: tokens em `src/apps/entregador/entregador.css` (`:root` e `:root[data-tema='noite']`). Use sempre os
  tokens (`--branco`, `--borda`, `--pilula-*`, `--ativo`) para dia e noite funcionarem juntos.

## Regras
- Só dados reais: o que ainda não existe no servidor fica documentado como futuro, nunca com número inventado.
- Celular primeiro: 16px de margem lateral, nada empurra a tela para o lado.
- Foco visível no teclado e `prefers-reduced-motion` respeitado.
