package br.com.deliverydasquebradas.entregador;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Oferta com o app fechado: o servidor manda só os dados (sem notificação pronta) e aqui o app monta um aviso que
 * repete o som da oferta até o entregador tocar, e some sozinho em 20 s (o tempo da oferta). Com o app aberto,
 * a própria tela da oferta toca o som. O resto segue para o plugin de notificações (Capacitor).
 */
public class OfertaMessagingService extends MessagingService {
    private static final String CANAL = "ofertas-toque";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage mensagem) {
        Map<String, String> dados = mensagem.getData();
        if ("oferta".equals(dados.get("tipo")) && !MainActivity.emPrimeiroPlano) mostrarOferta(dados);
        super.onMessageReceived(mensagem);
    }

    private void mostrarOferta(Map<String, String> dados) {
        NotificationManager avisos = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Uri som = Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.oferta);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel canal =
                    new NotificationChannel(CANAL, "Ofertas de entrega", NotificationManager.IMPORTANCE_HIGH);
            canal.setDescription("Toca em repetição enquanto a oferta estiver valendo (20 segundos).");
            canal.setSound(
                    som,
                    new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build());
            canal.enableVibration(true);
            canal.setVibrationPattern(new long[] {0, 400, 200, 400, 200, 400});
            canal.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            avisos.createNotificationChannel(canal);
        }
        long segundos = 20;
        try {
            segundos = Long.parseLong(dados.getOrDefault("segundos", "20"));
        } catch (NumberFormatException ignorar) {
            // fica nos 20 s
        }
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent aoTocar = PendingIntent.getActivity(
                this, 1, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification aviso = new NotificationCompat.Builder(this, CANAL)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(dados.getOrDefault("titulo", "Nova entrega"))
                .setContentText(dados.getOrDefault("texto", "Toque para ver e aceitar"))
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSound(som)
                .setVibrate(new long[] {0, 400, 200, 400, 200, 400})
                .setAutoCancel(true)
                .setTimeoutAfter(segundos * 1000)
                .setContentIntent(aoTocar)
                .build();
        // Repete o som até o entregador tocar ou o aviso sumir.
        aviso.flags |= Notification.FLAG_INSISTENT;
        avisos.notify(("oferta-" + dados.getOrDefault("pedido", "")).hashCode(), aviso);
    }
}
