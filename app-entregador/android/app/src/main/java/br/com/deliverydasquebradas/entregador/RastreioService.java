package br.com.deliverydasquebradas.entregador;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.os.Build;
import android.os.IBinder;
import android.os.Looper;
import androidx.core.app.NotificationCompat;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Scanner;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Localização com o app fechado: serviço em primeiro plano (com o aviso fixo "Você está online") que lê o GPS a
 * cada ~15 s e manda direto para o servidor, sem depender da página aberta. Para sozinho quando o servidor diz
 * que o entregador não está mais online nem em entrega, ou quando a sessão acaba.
 */
public class RastreioService extends Service {
    static final String EXTRA_URL = "url";
    static final String EXTRA_TOKEN = "token";
    private static final String PREFS = "rastreio";
    private static final String CANAL = "online";
    private static final int AVISO = 7301;
    static volatile boolean ativo = false;

    private FusedLocationProviderClient gps;
    private LocationCallback aoMover;
    private final ExecutorService envios = Executors.newSingleThreadExecutor();
    private String url;
    private String token;

    static void esquecer(Context contexto) {
        contexto.getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear().apply();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (intent != null && intent.getStringExtra(EXTRA_URL) != null) {
            url = intent.getStringExtra(EXTRA_URL);
            token = intent.getStringExtra(EXTRA_TOKEN);
            prefs.edit().putString(EXTRA_URL, url).putString(EXTRA_TOKEN, token).apply();
        } else {
            // O Android recriou o serviço: continua com o que estava guardado.
            url = prefs.getString(EXTRA_URL, null);
            token = prefs.getString(EXTRA_TOKEN, null);
        }
        mostrarAviso();
        if (url == null || token == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        comecarGps();
        ativo = true;
        return START_STICKY;
    }

    private void mostrarAviso() {
        NotificationManager avisos = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel canal =
                    new NotificationChannel(CANAL, "Você está online", NotificationManager.IMPORTANCE_LOW);
            canal.setDescription("Aviso fixo enquanto o app envia a sua localização para receber entregas.");
            canal.setShowBadge(false);
            avisos.createNotificationChannel(canal);
        }
        Intent abrir = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent aoTocar = PendingIntent.getActivity(
                this, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification aviso = new NotificationCompat.Builder(this, CANAL)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("Você está online")
                .setContentText("Recebendo entregas perto de você. Toque para abrir.")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setContentIntent(aoTocar)
                .build();
        // O Android exige o aviso logo que o serviço começa, mesmo que ele vá parar em seguida.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(AVISO, aviso, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(AVISO, aviso);
        }
    }

    private void comecarGps() {
        if (gps != null) return;
        gps = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest pedido = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 15_000)
                .setMinUpdateIntervalMillis(10_000)
                .build();
        aoMover = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult resultado) {
                Location local = resultado.getLastLocation();
                if (local != null) envios.execute(() -> enviar(local));
            }
        };
        try {
            gps.requestLocationUpdates(pedido, aoMover, Looper.getMainLooper());
        } catch (SecurityException semPermissao) {
            encerrar();
        }
    }

    private void enviar(Location local) {
        HttpURLConnection conexao = null;
        try {
            conexao = (HttpURLConnection) new URL(url).openConnection();
            conexao.setRequestMethod("POST");
            conexao.setConnectTimeout(10_000);
            conexao.setReadTimeout(10_000);
            conexao.setDoOutput(true);
            conexao.setRequestProperty("Content-Type", "application/json");
            conexao.setRequestProperty("x-rede-token", token);
            String corpo = String.format(
                    Locale.US,
                    "{\"latitude\":%.6f,\"longitude\":%.6f,\"precisao\":%.0f}",
                    local.getLatitude(),
                    local.getLongitude(),
                    local.getAccuracy());
            try (OutputStream saida = conexao.getOutputStream()) {
                saida.write(corpo.getBytes(StandardCharsets.UTF_8));
            }
            int status = conexao.getResponseCode();
            if (status == 401 || status == 403) {
                encerrar();
                return;
            }
            if (status == 200) {
                try (InputStream entrada = conexao.getInputStream();
                        Scanner leitor = new Scanner(entrada, "UTF-8")) {
                    String resposta = leitor.useDelimiter("\\A").hasNext() ? leitor.next() : "";
                    // Offline e sem entrega: o servidor não guarda mais, então o serviço para.
                    if (resposta.contains("\"guardada\":false")) encerrar();
                }
            }
        } catch (Exception semRede) {
            // Sem internet agora: tenta de novo na próxima leitura do GPS.
        } finally {
            if (conexao != null) conexao.disconnect();
        }
    }

    private void encerrar() {
        esquecer(this);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        ativo = false;
        if (gps != null && aoMover != null) gps.removeLocationUpdates(aoMover);
        envios.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
