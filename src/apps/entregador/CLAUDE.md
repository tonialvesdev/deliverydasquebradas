# App do entregador

- Roda no navegador e dentro do .apk (Capacitor, `server.url` remoto): mudança de tela publica pelo site, sem .apk
  novo. Lado Android: skill `ddq-capacitor-android`.
- Visual: `docs/DESIGN_SYSTEM.md`. Use os tokens de `entregador.css` (dia e `data-tema='noite'`), nunca cor fixa nova.
- Celular primeiro, uma mão: botões grandes (56px+), abas embaixo, nada empurra a tela para o lado.
- Regras de entrega, etapas e cliente ausente vêm do servidor (`server/services/despachoRede.ts`).
- Prévia local: config `previa-entregador` (porta 3611) com dados de teste numa pasta temporária.
