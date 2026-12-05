package br.com.deliverydasquebradas.cliente;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** App do cliente: abre o marketplace (/pedir) do Delivery das Quebradas. */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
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
}
