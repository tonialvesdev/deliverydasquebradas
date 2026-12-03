package br.com.deliverydasquebradas.entregador;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Ponte do app (página /entregador) com o serviço de localização: "iniciar" ao ficar online ou com entrega,
 * "parar" ao ficar offline. A permissão de localização é pedida pela página antes (tela "Ligar a localização?").
 */
@CapacitorPlugin(name = "Rastreio")
public class RastreioPlugin extends Plugin {

    @PluginMethod
    public void iniciar(PluginCall call) {
        String url = call.getString("url");
        String token = call.getString("token");
        if (url == null || token == null || !url.startsWith("https://")) {
            call.reject("Endereço ou sessão inválidos.");
            return;
        }
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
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
