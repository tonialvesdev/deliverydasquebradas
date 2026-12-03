package br.com.deliverydasquebradas.entregador;

import android.Manifest;
import android.content.Intent;
import android.location.Location;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/**
 * Ponte do app (página /entregador) com o GPS do celular. A permissão e a leitura da localização são feitas aqui,
 * pelo Android: a página carregada do site não recebe a permissão do app de forma confiável. "iniciar" liga o
 * serviço que envia a posição com o app fechado (aviso fixo "Você está online"); "parar" desliga.
 */
@CapacitorPlugin(
        name = "Rastreio",
        permissions = {
            @Permission(
                    alias = "localizacao",
                    strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}),
            @Permission(alias = "avisos", strings = {Manifest.permission.POST_NOTIFICATIONS})
        })
public class RastreioPlugin extends Plugin {

    private boolean localizacaoPermitida() {
        return getPermissionState("localizacao") == PermissionState.GRANTED;
    }

    /** Pede a localização (e, no Android 13+, os avisos, para o "Você está online" aparecer). */
    @PluginMethod
    public void pedirPermissao(PluginCall call) {
        if (localizacaoPermitida()) {
            responderPermissao(call);
            return;
        }
        requestPermissionForAlias("localizacao", call, "aoResponderLocalizacao");
    }

    @PermissionCallback
    private void aoResponderLocalizacao(PluginCall call) {
        if (localizacaoPermitida()
                && Build.VERSION.SDK_INT >= 33
                && getPermissionState("avisos") != PermissionState.GRANTED) {
            requestPermissionForAlias("avisos", call, "aoResponderAvisos");
            return;
        }
        responderPermissao(call);
    }

    @PermissionCallback
    private void aoResponderAvisos(PluginCall call) {
        responderPermissao(call);
    }

    private void responderPermissao(PluginCall call) {
        JSObject resposta = new JSObject();
        resposta.put("permitido", localizacaoPermitida());
        // "bloqueada": a pessoa marcou "não perguntar de novo"; só nas configurações do celular.
        resposta.put("estado", getPermissionState("localizacao").toString());
        call.resolve(resposta);
    }

    /** Posição atual (para o mapa do app). */
    @PluginMethod
    public void posicao(PluginCall call) {
        if (!localizacaoPermitida()) {
            call.reject("Localização não permitida.", "sem-permissao");
            return;
        }
        try {
            LocationServices.getFusedLocationProviderClient(getContext())
                    .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                    .addOnSuccessListener(local -> responderPosicao(call, local))
                    .addOnFailureListener(erro -> call.reject("GPS indisponível.", "sem-gps"));
        } catch (SecurityException semPermissao) {
            call.reject("Localização não permitida.", "sem-permissao");
        }
    }

    private void responderPosicao(PluginCall call, Location local) {
        if (local == null) {
            call.reject("GPS sem sinal.", "sem-gps");
            return;
        }
        JSObject resposta = new JSObject();
        resposta.put("latitude", local.getLatitude());
        resposta.put("longitude", local.getLongitude());
        resposta.put("precisao", local.getAccuracy());
        call.resolve(resposta);
    }

    @PluginMethod
    public void iniciar(PluginCall call) {
        String url = call.getString("url");
        String token = call.getString("token");
        if (url == null || token == null || !url.startsWith("https://")) {
            call.reject("Endereço ou sessão inválidos.");
            return;
        }
        if (!localizacaoPermitida()) {
            call.reject("Localização não permitida.", "sem-permissao");
            return;
        }
        Intent intent = new Intent(getContext(), RastreioService.class);
        intent.putExtra(RastreioService.EXTRA_URL, url);
        intent.putExtra(RastreioService.EXTRA_TOKEN, token);
        ContextCompat.startForegroundService(getContext(), intent);
        JSObject resposta = new JSObject();
        resposta.put("ativo", true);
        call.resolve(resposta);
    }

    @PluginMethod
    public void parar(PluginCall call) {
        RastreioService.esquecer(getContext());
        getContext().stopService(new Intent(getContext(), RastreioService.class));
        call.resolve();
    }

    @PluginMethod
    public void estado(PluginCall call) {
        JSObject resposta = new JSObject();
        resposta.put("ativo", RastreioService.ativo);
        call.resolve(resposta);
    }
}
