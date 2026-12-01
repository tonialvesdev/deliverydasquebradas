import { useEffect, useRef, useState } from 'react';
import { AnimatedNumber } from '../../components/motion';
import { api } from '../../services/api/client';
import { downloadBlob, drawMilestoneReel, milestonePoints, recordCanvas, REEL } from '../../utils/videoReel';

const seenKey = (businessId: string) => `deliverydq_milestone_seen_${businessId}`;

function seenMilestone(businessId: string) {
  try {
    return Number(window.localStorage.getItem(seenKey(businessId))) || 0;
  } catch {
    return 0;
  }
}

/** Avisa uma vez por marco alcançado. O número vem do servidor: pedidos que valem, sem os cancelados. */
export function MilestoneCard({ businessId, businessName }: { businessId: string; businessName: string }) {
  const [milestone, setMilestone] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [feedback, setFeedback] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let active = true;
    api
      .orderMilestone()
      .then((value) => {
        if (active && value.milestone && value.milestone > seenMilestone(businessId)) setMilestone(value.milestone);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [businessId]);

  if (!milestone) return null;
  const number = milestone.toLocaleString('pt-BR');

  const dismiss = () => {
    try {
      window.localStorage.setItem(seenKey(businessId), String(milestone));
    } catch {
      // Sem armazenamento, o aviso volta na próxima visita.
    }
    setMilestone(null);
  };

  const record = async () => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context) return;
    setRecording(true);
    setFeedback('');
    try {
      const points = milestonePoints(number);
      const reel = { number, label: 'pedidos', storeName: businessName, accent: '#fcbe14' };
      const { blob, extension } = await recordCanvas(canvas.current, (time) =>
        drawMilestoneReel(context, reel, points, time)
      );
      downloadBlob(blob, `marco-${milestone}-pedidos.${extension}`);
      setFeedback(
        extension === 'mp4' ? 'Vídeo baixado.' : 'Vídeo baixado em WebM. Para postar, gere no Chrome ou no Edge.'
      );
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível gravar o vídeo.');
    } finally {
      setRecording(false);
    }
  };

  return (
    <section className="milestone-card" aria-label="Marco de pedidos">
      <div>
        <p className="eyebrow">Marco alcançado</p>
        <strong>
          <AnimatedNumber value={milestone} duration={1400} /> pedidos
        </strong>
        <span>Parabéns! Sua loja alcançou {number} pedidos.</span>
        {feedback && <small role="status">{feedback}</small>}
      </div>
      <div className="milestone-card-actions">
        <button type="button" className="button secondary" disabled={recording} onClick={() => void record()}>
          {recording ? 'Gravando… mantenha esta aba aberta' : 'Baixar vídeo para postar'}
        </button>
        <button type="button" className="button secondary" disabled={recording} onClick={dismiss}>
          Fechar
        </button>
      </div>
      {/* Só existe para gerar o vídeo: fica fora da tela. */}
      <canvas
        ref={canvas}
        width={REEL.width}
        height={REEL.height}
        className="milestone-card-canvas"
        aria-hidden="true"
      />
    </section>
  );
}
