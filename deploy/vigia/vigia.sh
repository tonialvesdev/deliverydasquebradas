#!/bin/sh
# Vigia do Delivery das Quebradas no servidor (roda a cada minuto pelo systemd: deliverydq-vigia.timer).
# Se o site não responder 3 vezes seguidas, sobe o contêiner de novo; se continuar sem responder, reinicia.
# Não reinicia durante uma atualização (docker compose --build em andamento) nem mais que uma vez a cada 10 minutos.
# Quando o sistema volta, ele mesmo avisa os administradores no WhatsApp (server/services/monitorSistema.ts).

URL="${VIGIA_URL:-https://deliverydasquebradas.maispedidoai.tech/api/health}"
PASTA="${VIGIA_PASTA:-/opt/deliverydq}"
ESTADO=/var/lib/deliverydq-vigia
mkdir -p "$ESTADO"

if curl -fsS --max-time 15 "$URL" >/dev/null 2>&1; then
  if [ -s "$ESTADO/falhas" ]; then
    echo "vigia: site respondeu de novo depois de $(cat "$ESTADO/falhas") falha(s)"
  fi
  : >"$ESTADO/falhas"
  exit 0
fi

falhas=$(( $(cat "$ESTADO/falhas" 2>/dev/null || echo 0) + 1 ))
echo "$falhas" >"$ESTADO/falhas"
echo "vigia: site sem resposta ($falhas seguida(s))"
[ "$falhas" -lt 3 ] && exit 0

# Atualização em andamento: espera terminar.
if pgrep -f "docker compose.*--build" >/dev/null 2>&1 || pgrep -f "docker-compose.*--build" >/dev/null 2>&1; then
  echo "vigia: atualização em andamento, sem reiniciar"
  exit 0
fi

agora=$(date +%s)
ultimo=$(cat "$ESTADO/ultimo-reinicio" 2>/dev/null || echo 0)
if [ $((agora - ultimo)) -lt 600 ]; then
  echo "vigia: já reiniciou há menos de 10 minutos, aguardando"
  exit 0
fi
echo "$agora" >"$ESTADO/ultimo-reinicio"

cd "$PASTA" || exit 1
if [ "$falhas" -lt 6 ]; then
  echo "vigia: subindo os contêineres de novo"
  docker compose up -d
else
  echo "vigia: reiniciando os contêineres"
  docker compose restart
fi
