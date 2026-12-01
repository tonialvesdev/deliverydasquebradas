#!/bin/sh
# Apaga do servidor os instaladores antigos do app, deixando só as últimas versões.
# Rodar DEPOIS de enviar o latest.yml da versão nova (nunca apaga a versão que ele aponta).
#
#   ssh root@servidor "sh -s -- /pasta/dos/instaladores" < scripts/limpar-instaladores-antigos.sh
#
# A atualização automática e a página /download só usam a versão do latest.yml; a anterior fica
# guardada para voltar rápido se a nova der problema.
set -eu

pasta="${1:?Falta a pasta dos instaladores}"
manter="${2:-2}"
cd "$pasta"

atual=$(sed -n 's/^version: *//p' latest.yml 2>/dev/null | tr -d "\"' \r")
if [ -z "$atual" ]; then
  echo "latest.yml sem versão: nenhum instalador apagado."
  exit 0
fi

versoes=$(ls | sed -n 's/^DeliveryDasQuebradas Setup \([0-9][0-9.]*\)\.exe$/\1/p' | sort -t. -k1,1n -k2,2n -k3,3n)
total=$(printf '%s\n' "$versoes" | grep -c . || true)
apagar=$((total - manter))
[ "$apagar" -gt 0 ] || { echo "Nada para apagar ($total versões)."; exit 0; }

printf '%s\n' "$versoes" | head -n "$apagar" | while read -r v; do
  [ "$v" = "$atual" ] && continue
  rm -f -- "DeliveryDasQuebradas Setup $v.exe" "DeliveryDasQuebradas Setup $v.exe.blockmap"
  echo "Apagado: $v"
done
