# Vigia do servidor

Confere a cada minuto se o site responde em `/api/health`. Depois de 3 falhas seguidas, sobe os contêineres
de novo (`docker compose up -d`); se continuar sem responder, reinicia (`docker compose restart`). Não mexe
durante uma atualização e reinicia no máximo uma vez a cada 10 minutos.

Instalar (no servidor, uma vez):

    cp /opt/deliverydq/deploy/vigia/deliverydq-vigia.service /opt/deliverydq/deploy/vigia/deliverydq-vigia.timer /etc/systemd/system/
    systemctl daemon-reload && systemctl enable --now deliverydq-vigia.timer

Ver o que ele fez: `journalctl -u deliverydq-vigia --since today`

O aviso no WhatsApp de "o sistema ficou fora do ar de tal hora até tal hora" sai do próprio sistema quando ele
volta (server/services/monitorSistema.ts). Para saber enquanto ele ainda está fora (servidor inteiro desligado),
use um monitor externo gratuito, como o UptimeRobot, apontado para https://deliverydasquebradas.maispedidoai.tech/api/health.
