import { useEffect, useState } from 'react';
import { api } from '../services/api/client';
import { LOCATION_INTERVAL_MS } from '../utils/rastreamento';

export type SharingState = 'off' | 'asking' | 'on' | 'denied' | 'unavailable';

/**
 * Manda a posição do entregador enquanto ele tem pedido em rota (no máximo a cada 15 s) e mantém a tela acesa
 * para o navegador não pausar o envio. Para sozinho quando não há mais nada em rota.
 */
export function useCourierLocation(token: string, inRoute: boolean): SharingState {
  const [state, setState] = useState<SharingState>('off');

  useEffect(() => {
    if (!inRoute) {
      setState('off');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState('unavailable');
      return;
    }
    setState('asking');
    let lastSent = 0;
    let wakeLock: { release: () => Promise<void> } | null = null;
    const keepAwake = () => {
      const lock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<typeof wakeLock> } })
        .wakeLock;
      lock
        ?.request('screen')
        .then((value) => {
          wakeLock = value;
        })
        .catch(() => undefined);
    };
    keepAwake();
    // O navegador solta a tela acesa quando a aba some; volta a pedir quando ela reaparece.
    const onVisible = () => document.visibilityState === 'visible' && keepAwake();
    document.addEventListener('visibilitychange', onVisible);
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        setState('on');
        const now = Date.now();
        if (now - lastSent < LOCATION_INTERVAL_MS) return;
        lastSent = now;
        void api
          .courierLocation(token, {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy
          })
          .catch(() => undefined);
      },
      (error) => setState(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', onVisible);
      void wakeLock?.release().catch(() => undefined);
    };
  }, [token, inRoute]);

  return state;
}
