import { leaveSupportSession } from '../../services/session/store';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Acesso de suporte: faixa fixa no topo enquanto o administrador está na conta de um cliente. Tudo o que ele
 * salva vale na conta do cliente; senha, verificação em duas etapas e cobrança ficam com o dono.
 */
export function SuporteBanner({ storeName, expiresAt }: { storeName: string; expiresAt: string }) {
  const sair = () => {
    leaveSupportSession();
    window.location.assign('/central');
  };
  return (
    <div className="plan-banner is-support" role="status">
      <div>
        <strong>Modo suporte: você está na conta de {storeName}</strong>
        <span>
          O que você salvar vale para a loja na hora. O acesso termina às {hora(expiresAt)} e fica registrado nas
          Atividades da loja.
        </span>
      </div>
      <button type="button" onClick={sair}>
        Voltar para minha conta
      </button>
    </div>
  );
}
