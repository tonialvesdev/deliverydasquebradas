package br.com.deliverydasquebradas.entregador;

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
