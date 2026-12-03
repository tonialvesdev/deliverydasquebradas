package br.com.deliverydasquebradas.entregador;

import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * Voz do app ("Você está online", "Você está offline"): o motor de fala do próprio Android, em português do
 * Brasil. Nos celulares com o padrão do Google, é a voz dos Serviços de fala do Google.
 */
@CapacitorPlugin(name = "Voz")
public class VozPlugin extends Plugin {
    private TextToSpeech fala;
    private boolean pronta = false;

    @Override
    public void load() {
        fala = new TextToSpeech(getContext(), (situacao) -> {
            if (situacao != TextToSpeech.SUCCESS) return;
            int idioma = fala.setLanguage(new Locale("pt", "BR"));
            pronta = idioma != TextToSpeech.LANG_MISSING_DATA && idioma != TextToSpeech.LANG_NOT_SUPPORTED;
        });
    }

    @PluginMethod
    public void falar(PluginCall call) {
        String texto = call.getString("texto", "");
        JSObject resposta = new JSObject();
        if (!pronta || texto == null || texto.isEmpty()) {
            resposta.put("falou", false);
            call.resolve(resposta);
            return;
        }
        fala.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "ddq-" + System.currentTimeMillis());
        resposta.put("falou", true);
        call.resolve(resposta);
    }

    @Override
    protected void handleOnDestroy() {
        if (fala != null) fala.shutdown();
        super.handleOnDestroy();
    }
}
