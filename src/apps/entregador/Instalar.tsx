import { useEffect, useState } from 'react';

/**
 * "Instalar o app": no Android, o .apk do entregador (baixado do próprio site); no iPhone, o passo a passo do Safari
 * para pôr na tela de início; no computador, a instalação que o navegador oferecer. Já instalado (aberto pelo app ou
 * pela tela inicial), o convite some.
 */
type EventoDeInstalacao = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const jaInstalado = () =>
  // Dentro do app Android (Capacitor) o convite não aparece.
  Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) ||
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const ehAndroid = () => /android/i.test(navigator.userAgent);
const APK = '/downloads/entregador/entregador-ddq.apk';

export function InstalarApp() {
  const [evento, setEvento] = useState<EventoDeInstalacao | null>(null);
  const [instalado, setInstalado] = useState(jaInstalado);
  const [passoAPasso, setPassoAPasso] = useState(false);
  useEffect(() => {
    const aoOferecer = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoDeInstalacao);
    };
    const aoInstalar = () => setInstalado(true);
    window.addEventListener('beforeinstallprompt', aoOferecer);
    window.addEventListener('appinstalled', aoInstalar);
    return () => {
      window.removeEventListener('beforeinstallprompt', aoOferecer);
      window.removeEventListener('appinstalled', aoInstalar);
    };
  }, []);
  if (instalado) return null;
  if (ehAndroid())
    return (
      <div className="ent-instalar">
        <img src="/entregador-96.png" alt="" width={44} height={44} />
        <div>
          <strong>Baixe o app no celular</strong>
          <span>
            Abre em tela cheia, com o ícone na tela inicial. Se o Android pedir, permita instalar pelo navegador.
          </span>
        </div>
        <a href={APK} download>
          Baixar
        </a>
      </div>
    );
  const instalar = async () => {
    if (evento) {
      await evento.prompt();
      const { outcome } = await evento.userChoice;
      if (outcome === 'accepted') setInstalado(true);
      setEvento(null);
      return;
    }
    setPassoAPasso(true);
  };
  return (
    <div className="ent-instalar">
      <img src="/entregador-96.png" alt="" width={44} height={44} />
      <div>
        <strong>Instale o app no celular</strong>
        <span>Fica na tela inicial e abre em tela cheia, sem loja de apps.</span>
        {passoAPasso &&
          (ehIphone() ? (
            <ol>
              <li>Abra este endereço no Safari.</li>
              <li>
                Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).
              </li>
              <li>
                Escolha <b>Adicionar à Tela de Início</b> e confirme.
              </li>
            </ol>
          ) : (
            <ol>
              <li>
                Abra o menu do navegador (<b>⋮</b>).
              </li>
              <li>
                Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.
              </li>
            </ol>
          ))}
      </div>
      {!passoAPasso && (
        <button type="button" onClick={() => void instalar()}>
          Instalar
        </button>
      )}
    </div>
  );
}
