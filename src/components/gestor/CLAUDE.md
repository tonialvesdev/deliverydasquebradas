# Gestor de pedidos

- Visual: siga `docs/DESIGN_SYSTEM.md` (farol, pílulas, cartões, ação só com o mouse).
- Estilos em `src/styles/gestor-pedidos.css`; o escuro é gerado (`npm run theme:dark`) e os ajustes à mão ficam em
  `src/styles/painel-noite.css`.
- Regras de tempo e atraso vêm de `src/components/pdv/operacao.ts` e `pdv/orders.ts`: não duplique a conta aqui.
- O PDV em tela cheia (`PdvOrderDetail` sem `layout="panel"`) não muda com o visual do gestor.
- Prévia local: config `gestor-local` (porta 3613) com a conta de demonstração.
