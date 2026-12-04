import { useEffect, useRef, useState } from 'react';
import { codigoLido } from '../../utils/checkinQr';

/**
 * Check-in na loja: lê o QR impresso no balcão pela câmera (leitor de código do próprio navegador) ou aceita os 6
 * números digitados. Sem câmera ou sem leitor no aparelho, fica só a digitação.
 */

type Detector = { detect: (fonte: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type ConstrutorDeDetector = new (opcoes: { formats: string[] }) => Detector;

const leitorDisponivel = () =>
  typeof window !== 'undefined' &&
  'BarcodeDetector' in window &&
  Boolean(navigator.mediaDevices?.getUserMedia);

export function LerCheckin({
  nomeDaLoja,
  enviando,
  erro,
  aoConfirmar,
  aoFechar
}: {
  nomeDaLoja: string;
  enviando: boolean;
  erro: string;
  aoConfirmar: (codigo: string) => void;
  aoFechar: () => void;
}) {
  const [digitado, setDigitado] = useState('');
  const [lendo, setLendo] = useState(false);
  const [problema, setProblema] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const confirmar = useRef(aoConfirmar);
  confirmar.current = aoConfirmar;

  useEffect(() => {
    if (!lendo) return;
    let ativo = true;
    let fluxo: MediaStream | undefined;
    let quadro = 0;
    const Construtor = (window as unknown as { BarcodeDetector: ConstrutorDeDetector }).BarcodeDetector;
    const detector = new Construtor({ formats: ['qr_code'] });
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(async (camera) => {
        fluxo = camera;
        if (!ativo || !video.current) return camera.getTracks().forEach((faixa) => faixa.stop());
        video.current.srcObject = camera;
        await video.current.play();
        const procurar = async () => {
          if (!ativo || !video.current) return;
          const achados = await detector.detect(video.current).catch(() => []);
          const codigo = achados.map((item) => codigoLido(item.rawValue)).find(Boolean);
          if (codigo) {
            setLendo(false);
            confirmar.current(codigo);
            return;
          }
          quadro = window.setTimeout(() => void procurar(), 250);
        };
        void procurar();
      })
      .catch(() => {
        if (!ativo) return;
        setLendo(false);
        setProblema('Não deu para abrir a câmera. Digite os 6 números impressos embaixo do QR.');
      });
    return () => {
      ativo = false;
      window.clearTimeout(quadro);
      fluxo?.getTracks().forEach((faixa) => faixa.stop());
    };
  }, [lendo]);

  const codigo = codigoLido(digitado);
  return (
    <div className="trb-checkin" role="dialog" aria-labelledby="trb-checkin-titulo">
      <div>
        <h2 id="trb-checkin-titulo">Check-in na {nomeDaLoja}</h2>
        <p>Leia o QR que fica no balcão da loja. Sem câmera, digite os 6 números impressos embaixo dele.</p>
        {lendo ? (
          <div className="trb-checkin-camera">
            <video ref={video} playsInline muted />
            <span aria-hidden="true" />
          </div>
        ) : (
          leitorDisponivel() && (
            <button type="button" className="ent-botao" onClick={() => setLendo(true)} disabled={enviando}>
              Ler o QR da loja
            </button>
          )
        )}
        <label className="ent-campo trb-codigo">
          <span>Código do check-in</span>
          <input
            inputMode="numeric"
            maxLength={6}
            value={digitado}
            onChange={(evento) => setDigitado(evento.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
          />
        </label>
        {(problema || erro) && (
          <p className="ent-erro" role="alert">
            {erro || problema}
          </p>
        )}
        <div className="trb-local-botoes">
          <button type="button" className="ent-botao is-secundario" onClick={aoFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className="ent-botao"
            onClick={() => aoConfirmar(codigo)}
            disabled={enviando || !codigo}
          >
            {enviando ? 'Conferindo…' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}
