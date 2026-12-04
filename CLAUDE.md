# Delivery das Quebradas

Responda sempre em português do Brasil.

Este projeto nasceu de uma cópia do MaisPedidos (E:\MaisPedidos) em 2026-12-01 e vai virar um marketplace de delivery. Os dois são independentes: nada feito aqui pode mexer no MaisPedidos (código, servidor, contêineres, volumes ou domínio maispedidoai.tech).

Marca: logo em `marca/logo-deliverydasquebradas.png`, cores preto, vermelho, laranja e amarelo. Ícones gerados com `python scripts/gerar-icones.py`.

Visual: gestor, app do entregador e Central seguem `docs/DESIGN_SYSTEM.md` (fonte Inter pesada). Skills do projeto em `.claude/skills` (React Best Practices, Composition Patterns, ddq-capacitor-android) além da Frontend Design.

Publicação: publicar no servidor quando a tarefa pedir ("suba", "publique"); sem pedido, mostrar no localhost. Sempre backup antes e só o contêiner `deliverydq`.
