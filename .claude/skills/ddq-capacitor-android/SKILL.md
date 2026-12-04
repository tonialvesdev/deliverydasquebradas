---
name: ddq-capacitor-android
description: Gerar, assinar e publicar o .apk do app do entregador (Capacitor 7, pasta app-entregador). Use quando a tarefa mexer no lado Android (nome, ícone, permissões, plugins Java, FCM, versão) ou pedir um .apk novo.
---

# App Android do entregador (Capacitor)

## Quando precisa de .apk novo
O app carrega as telas do site (`server.url` = https://deliverydasquebradas.maispedidoai.tech/entregador).
Mudou só React/CSS do entregador? **Não gere .apk**: basta publicar o site.
Gere .apk só se mudar: nome, ícone, abertura, permissões, plugins Java, `capacitor.config.json`, Firebase.

## Onde fica cada coisa
- Projeto Android: `app-entregador/android` (plugins próprios: RastreioPlugin, VozPlugin, OfertaMessagingService).
- Ícones e abertura: `python scripts/gerar-icones-apk.py`.
- SDK: `D:\Android Studio` (o C: tem pouco espaço). JDK: o `jbr` do Android Studio.
- Chave de assinatura e senha: `D:\DeliveryDasQuebradas-chaves` (fora do git). Sem ela não dá para atualizar o app
  instalado. Nunca copiar para o repositório nem mostrar a senha.

## Gerar
```bash
npm run apk:entregador -- <versao>
```
Sai em `release-apk/entregador-ddq.apk`. Suba a versão a cada .apk novo.

## Publicar (só quando a tarefa pedir)
1. `scp` do .apk para o VPS (`ssh -i ~/.ssh/maispedidos_vps root@189.24.4.129`).
2. `docker cp` para `/downloads/entregador/entregador-ddq.apk` no contêiner `deliverydq`.
3. Nunca copie instaladores para a Área de Trabalho do usuário; ele atualiza pelo app.

## Nunca
- Mexer no MaisPedidos (código, contêineres, volumes ou domínio maispedidoai.tech raiz).
- Publicar na Play Store (decisão do usuário: só pelo site).
