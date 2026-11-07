import { useState } from 'react';
import { api } from '../../services/api/client';

/** Aviso no topo do painel enquanto o dono não confirma o e-mail: o cardápio ainda não está publicado. */
export function EmailConfirmBanner({ email }: { email: string }) {
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const resend = async () => {
    setSending(true);
    setFeedback('');
    try {
      await api.resendEmailConfirmation();
      setFeedback('Enviamos um link novo. Confira também a caixa de spam.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível enviar agora. Tente de novo.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="plan-banner is-warn" role="status">
      <div>
        <strong>Confirme seu e-mail para publicar o cardápio</strong>
        <span>{feedback || `Enviamos um link para ${email}. Até lá, sua loja não recebe pedidos.`}</span>
      </div>
      <button type="button" disabled={sending} onClick={() => void resend()}>
        {sending ? 'Enviando…' : 'Reenviar e-mail'}
      </button>
    </div>
  );
}
