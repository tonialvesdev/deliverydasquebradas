---
name: ddq-capacitor-android
description: Gerar, assinar e publicar o .apk dos apps Android do DDQ (Capacitor 7): entregador (app-entregador) e cliente (app-cliente). Use quando a tarefa mexer no lado Android (nome, ícone, permissões, plugins Java, FCM, versão) ou pedir um .apk novo.
---

# Apps Android do DDQ (Capacitor): entregador e cliente

## Quando precisa de .apk novo
Os apps carregam as telas do site (`server.url` = .../entregador e .../pedir).
Mudou só React/CSS? **Não gere .apk**: basta publicar o site.
Gere .apk só se mudar: nome, ícone, abertura, permissões, plugins Java/Capacitor, `capacitor.config.json`, Firebase.

## Onde fica cada coisa
- Projetos Android: `app-entregador/android` (plugins próprios: RastreioPlugin, VozPlugin, OfertaMessagingService) e
  `app-cliente/android`. Os dois têm `@capacitor/app` (o aviso de versão nova lê a versão instalada) e, no
  MainActivity, o download do .apk abre no navegador do celular.
- Ícones e abertura: `python scripts/gerar-icones-apk.py` (entregador) ou `python scripts/gerar-icones-apk.py cliente`.
- SDK: `D:\Android Studio` (o C: tem pouco espaço). JDK: o `jbr` do Android Studio.
- Chaves de assinatura e senhas: `D:\DeliveryDasQuebradas-chaves` (fora do git). Sem elas não dá para atualizar o app
  instalado. Nunca copiar para o repositório nem mostrar a senha.

## Gerar
```bash
npm run apk:entregador -- <versao>
```
```bash
npm run apk:cliente -- <versao>
```
Suba a versão a cada .apk novo. Acrescente `--obrigatoria` quando o app antigo não puder continuar em uso (ele bloqueia
até atualizar). Saem `release-apk/<app>-ddq.apk` e `release-apk/<app>-versao.json`.

## Publicar (só quando a tarefa pedir)
1. `scp` do .apk e do `<app>-versao.json` para o VPS (`ssh -i ~/.ssh/maispedidos_vps root@189.24.4.129`).
2. Mover para o volume `/var/lib/docker/volumes/deliverydq_downloads/_data/<app>/` como `<app>-ddq.apk` e
   `versao.json`, com dono `1000:1000` (`docker cp`/`mkdir` dentro do contêiner falham por permissão).
3. Conferir o md5 do arquivo baixado do site com o local. Publicar o `versao.json` é o que faz o aviso
   "Tem uma versão nova do app" aparecer para quem tem o app instalado.
4. Nunca copie instaladores para a Área de Trabalho do usuário; ele atualiza pelo app.

## Nunca
- Mexer no MaisPedidos (código, contêineres, volumes ou domínio maispedidoai.tech raiz).
- Publicar na Play Store (decisão do usuário: só pelo site).
