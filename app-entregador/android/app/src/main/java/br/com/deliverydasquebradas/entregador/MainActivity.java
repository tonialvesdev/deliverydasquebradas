package br.com.deliverydasquebradas.entregador;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** App na tela: a oferta toca pela própria página, sem o aviso nativo repetindo por cima. */
    static volatile boolean emPrimeiroPlano = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins próprios: localização com o app fechado e a voz do app.
        registerPlugin(RastreioPlugin.class);
        registerPlugin(VozPlugin.class);
        super.onCreate(savedInstanceState);
        // Download (o .apk da versão nova, no aviso "Atualizar"): o WebView não baixa arquivos sozinho, então o link
        // abre no navegador do celular, que baixa e oferece instalar por cima.
        getBridge()
            .getWebView()
            .setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                    // Sem navegador para abrir: a página mostra o endereço para copiar.
                }
            });
    }

    @Override
    public void onResume() {
        super.onResume();
        emPrimeiroPlano = true;
    }

    @Override
    public void onPause() {
        emPrimeiroPlano = false;
        super.onPause();
    }
}
