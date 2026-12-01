/** Avisa o painel que a senha foi trocada (o aviso de senha provisória sai na hora). */
export const SENHA_TROCADA = 'deliverydq:senha-trocada';

/** Aviso no topo do painel enquanto o cliente usa a senha que o consultor gerou. */
export function SenhaProvisoriaBanner({ onTrocar }: { onTrocar: () => void }) {
  return (
    <div className="plan-banner is-warn" role="status">
      <div>
        <strong>Você está usando a senha provisória</strong>
        <span>Ela foi criada pelo consultor. Troque por uma senha só sua, que você lembre.</span>
      </div>
      <button type="button" onClick={onTrocar}>
        Trocar senha
      </button>
    </div>
  );
}
