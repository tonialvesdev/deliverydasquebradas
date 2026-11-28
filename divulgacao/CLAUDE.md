Before designing, generating or animating anything, read MOTION.md in full.

Every colour, font, timing and motion value comes from that file.

The file sets the look, not the ambition. When I say go all out, go all out.

If something I ask for is not covered there, ask me rather than choosing for yourself.

When you have finished, check your own frames against MOTION.md, fix what fails, and only then show me.

---

# Material de divulgação do MaisPedidos

Leia também `brand.md` e `ROTEIRO-VIDEO.md`. Responda sempre em português do Brasil.

## Regras obrigatórias

1. **O sistema já existe.** Não reconstruir o MaisPedidos nem iniciar um projeto substituto.
2. Não alterar código, banco de dados, arquitetura, rotas, componentes ou funcionalidades do sistema para produzir uma peça. Tudo que for de divulgação fica em `divulgacao/`.
3. Mostrar apenas capturas ou gravações reais da versão atual. Não recolorir nem simular telas.
4. Não inventar telas, gráficos, números, depoimentos, clientes, avaliações, integrações ou funcionalidades.
5. Não apresentar como disponível o que é só ideia ou planejamento. Seguir a tabela "O que pode ser divulgado" de `ROTEIRO-VIDEO.md`.
6. Não expor dados pessoais, dados de clientes, credenciais, tokens, informações financeiras ou conteúdo sensível.
7. Se faltar uma captura ou um arquivo, pedir ao usuário. Não preencher com interface falsa.
8. Preservar a logo e a paleta de `brand.md`.
9. Não inventar o link de divulgação. Enquanto não existir, a peça final não sai com endereço.
10. **Não iniciar a produção final de um vídeo antes de o usuário aprovar o roteiro.**

## Capturar as telas reais

Usa a conta de demonstração e uma pasta de dados temporária, sem tocar nos dados reais. O app precisa estar compilado (`npm run build` e `npm run build:server`).

```bash
# Terminal 1: servidor temporário
E2E_PORT=3690 node tests/e2e/start-server.mjs

# Terminal 2: salva as telas nos temas escuro e claro, na pasta indicada
node divulgacao/scripts/capturar-telas.cjs divulgacao/capturas/todas
```

## Produzir o vídeo

```bash
# 1. Grava as telas reais em divulgacao/video/clipes
node divulgacao/scripts/gravar-telas.cjs

# 2. Compõe a trilha em divulgacao/saida/trilha.wav
node divulgacao/scripts/compor-musica.cjs

# 3. Exporta. Para só conferir, use --amostras 12,29,36
node divulgacao/scripts/exportar-video.cjs
node divulgacao/scripts/exportar-video.cjs --formato vertical

# Opcional: chamada final e outra música
node divulgacao/scripts/exportar-video.cjs --cta "Texto da chamada" --musica caminho/da-faixa.mp3
```

Os vídeos saem em `divulgacao/saida/`. Essa pasta e `video/clipes/` são geradas e ficam fora do Git.

## Ferramentas

- Chrome instalado, para as capturas pelo Playwright do projeto.
- FFmpeg e FFprobe, para exportar e conferir os vídeos.
- Skills de vídeo: `launch-video`, `motion-effects`, `reel-export`.
- Fontes em `video/fonts/`, baixadas do Google Fonts (licença OFL).

## Organização

- `brand.md`, `MOTION.md`: identidade e movimento.
- `ROTEIRO-VIDEO.md`: roteiro do vídeo de apresentação.
- `ROTEIRO-TRAFEGO-PAGO.md`: vídeo de 30 s e peças estáticas para tráfego pago (deliverys), com o passo a passo de produção. Entrega em `E:\VídeosComerciais`.
- `capturas/referencia/`: telas antigas da conta demo vazia, anteriores à identidade verde. Não servem para o vídeo final.
- `examples/`: quadros de referência de animação, quando existirem.
- `video/`: composição do vídeo (`index.html`) e fontes.
- `scripts/`: gravação, trilha, exportação e capturas.
- `saida/`: vídeos e trilha gerados.
