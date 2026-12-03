package br.com.deliverydasquebradas.entregador;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin próprio: localização com o app fechado enquanto o entregador está online.
        registerPlugin(RastreioPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
