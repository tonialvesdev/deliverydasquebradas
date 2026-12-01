import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api/client';
import type { WhatsAppStatus } from '../../types';

const MOTIVO: Record<NonNullable<WhatsAppStatus['queda']>['motivo'], string> = {
  celular: 'Ele foi desconectado pelo celular.',
  'outro-lugar': 'A conexão foi aberta em outro lugar.',
  'sem-conexao': 'A conexão caiu e não voltou sozinha.'
};

/**
 * Faixa no topo do painel quando o WhatsApp (QR Code ou número) caiu sem a loja pedir: o robô, os avisos de
 * pedido e os códigos de login param. Confere a cada minuto e ao voltar para a janela.
 */
export function WhatsAppQuedaBanner({
  podeConectar,
  naTelaDoWhatsapp
}: {
  podeConectar: boolean;
  naTelaDoWhatsapp: boolean;
}) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<WhatsAppStatus | null>(null);

  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .whatsappStatus()
        .then((proximo) => ativo && setStatus(proximo))
        .catch(() => undefined);
    void carregar();
    const timer = window.setInterval(carregar, 60_000);
    const aoVoltar = () => document.visibilityState === 'visible' && void carregar();
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      ativo = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [naTelaDoWhatsapp]);

  const queda = status?.queda;
  if (!queda || status?.web?.status === 'conectado' || naTelaDoWhatsapp) return null;

  return (
    <div className="plan-banner is-danger" role="alert">
      <div>
        <strong>WhatsApp desconectado</strong>
        <span>
          {MOTIVO[queda.motivo]} O robô, os avisos de pedido e os códigos de login pelo WhatsApp estão parados
          {podeConectar ? '.' : ': peça ao responsável pela loja para conectar de novo.'}
        </span>
      </div>
      {podeConectar && (
        <button type="button" onClick={() => navigate({ pathname: '/dashboard', search: '?tela=whatsapp' })}>
          Conectar de novo
        </button>
      )}
    </div>
  );
}
