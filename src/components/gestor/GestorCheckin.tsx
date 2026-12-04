import { useState } from 'react';
import { api, type CheckinNoGestor } from '../../services/api/client';
import type { ValidadeDoCheckin } from '../../utils/checkinQr';
import { imprimirCheckin } from './checkinImpressao';

/**
 * Ajustes · Check-in por QR: o lojista liga, escolhe a validade (7 dias ou 1 mês) e imprime o QR na térmica. Com o
 * QR valendo, o entregador da rede só marca "cheguei na loja" lendo o QR (ou digitando os 6 números).
 */

const quando = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

export function GestorCheckin({
  estado,
  onChange,
  businessId,
  businessName
}: {
  estado: CheckinNoGestor | null;
  onChange: (estado: CheckinNoGestor) => void;
  businessId: string;
  businessName: string;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');
  const checkin = estado?.checkin ?? null;
  const ligado = Boolean(checkin?.ligado);
  const dias: ValidadeDoCheckin = checkin?.dias ?? 7;

  const executar = async (acao: () => Promise<CheckinNoGestor>, imprimir = false) => {
    setOcupado(true);
    setAviso('');
    try {
      const novo = await acao();
      onChange(novo);
      if (imprimir && novo.checkin) {
        const erro = await imprimirCheckin(novo.checkin, businessId, businessName);
        setAviso(erro ?? 'QR enviado para a impressora. Deixe à vista no balcão.');
      }
    } catch (falha) {
      setAviso(falha instanceof Error ? falha.message : 'Não foi possível salvar.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="gestor-checkin">
      <label className="gestor-interruptor">
        <span>
          <strong>Check-in por QR</strong>
          <small>O entregador da rede lê o QR impresso no balcão para marcar que chegou na loja.</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={ligado}
          className={ligado ? 'is-on' : ''}
          disabled={ocupado}
          onClick={() => void executar(() => api.mudarCheckin(!ligado, dias), !ligado)}
        >
          <i />
        </button>
      </label>
      {ligado && checkin && (
        <>
          <div className="gestor-checkin-validade" role="radiogroup" aria-label="Validade do QR">
            {([7, 30] as const).map((opcao) => (
              <button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={dias === opcao}
                disabled={ocupado}
                onClick={() => void executar(() => api.mudarCheckin(true, opcao))}
              >
                {opcao === 7 ? '7 dias' : '1 mês'}
              </button>
            ))}
          </div>
          <p className={`gestor-checkin-situacao is-${estado?.situacao}`}>
            {estado?.situacao === 'vencido'
              ? `O QR venceu em ${quando(checkin.expiraEm)}: imprima outro.`
              : estado?.situacao === 'vencendo'
                ? `O QR vence em ${quando(checkin.expiraEm)}. Imprima outro para não parar.`
                : `QR valendo até ${quando(checkin.expiraEm)} · código ${checkin.codigo}`}
          </p>
          <div className="gestor-checkin-acoes">
            <button
              type="button"
              className="primary"
              disabled={ocupado}
              onClick={() => void executar(() => api.novoCheckin(dias), true)}
            >
              Imprimir QR novo
            </button>
            {estado?.situacao !== 'vencido' && (
              <button
                type="button"
                disabled={ocupado}
                onClick={() => {
                  setOcupado(true);
                  void imprimirCheckin(checkin, businessId, businessName)
                    .then((erro) => setAviso(erro ?? 'QR enviado para a impressora.'))
                    .finally(() => setOcupado(false));
                }}
              >
                Reimprimir o atual
              </button>
            )}
          </div>
        </>
      )}
      {aviso && (
        <p className="gestor-checkin-aviso" role="status">
          {aviso}
        </p>
      )}
    </div>
  );
}
