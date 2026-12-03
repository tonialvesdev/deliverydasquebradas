import { useEffect, useState } from 'react';

/**
 * "Instalar o app": o app do entregador vai para a tela inicial do celular, com o ícone próprio, e abre em tela cheia.
 * No Android (Chrome, Samsung, Edge) o navegador oferece a instalação e um toque resolve; no iPhone não existe esse
 * botão, então aparece o passo a passo do Safari. Já instalado (aberto pela tela inicial), o convite some.
 */
type EventoDeInstalacao = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const jaInstalado = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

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
