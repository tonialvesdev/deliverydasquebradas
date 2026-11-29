import { useEffect, useState } from 'react';
import { api, type AdminSubscriptions } from '../../services/api/client';
import { Icon, type IconName } from '../Icon';
import { HistoricoMensal, PizzaPlanos } from './AssinaturasPanel';
import { contasACobrar, DIAS_PARA_COBRAR, DIAS_PARADA, diasSemPedido } from './AssinaturasExtras';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type AdminDestino = 'subscriptions' | 'ai-costs' | 'support' | 'errors';

type Cartao = {
  id: string;
  icone: IconName;
  rotulo: string;
  valor: string;
  detalhe: string;
  destino: AdminDestino;
  tom?: 'lucro' | 'alerta' | 'negativo';
};

/**
 * Início da administração: os números que pedem atenção, cada um levando à sua aba. Quem não cuida dos planos
 * (atendente, devs) vê só os cartões da própria área.
 */
export function AdminInicio({
  verPlanos,
  chamadosAbertos,
  errosRecentes,
  onIr
}: {
  verPlanos: boolean;
  chamadosAbertos: number | null;
  errosRecentes: number | null;
  onIr: (destino: AdminDestino) => void;
}) {
  const [dados, setDados] = useState<AdminSubscriptions | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    if (!verPlanos) return;
    let vivo = true;
    api
      .adminSubscriptions()
      .then((resultado) => vivo && setDados(resultado))
      .catch((reason) => vivo && setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      vivo = false;
    };
  }, [verPlanos]);

  const aCobrar = dados ? contasACobrar(dados.accounts).length : 0;
  const paradas = dados
    ? dados.accounts.filter((account) => {
        if (account.situation === 'inactive') return false;
        const dias = diasSemPedido(account);
        return dias === null || dias >= DIAS_PARADA;
      }).length
    : 0;
  const cartoes: Cartao[] = [
    ...(dados
      ? [
          {
            id: 'cobrar',
            icone: 'bell' as const,
            rotulo: 'A cobrar',
            valor: String(aCobrar),
            detalhe: aCobrar ? `Vencem em até ${DIAS_PARA_COBRAR} dias ou venceram` : 'Ninguém para cobrar agora',
            destino: 'subscriptions' as const,
            tom: aCobrar ? ('alerta' as const) : undefined
          },
          {
            id: 'paradas',
            icone: 'clock' as const,
            rotulo: 'Lojas paradas',
            valor: String(paradas),
            detalhe: paradas ? `Sem pedidos há ${DIAS_PARADA} dias ou mais` : 'Todas vendendo',
            destino: 'subscriptions' as const,
            tom: paradas ? ('alerta' as const) : undefined
          },
          {
            id: 'receita',
            icone: 'wallet' as const,
            rotulo: 'Receita do mês',
            valor: brl(dados.revenueBrl),
            detalhe: `Pago pelo sistema · ${dados.counts.active} conta${dados.counts.active === 1 ? '' : 's'} com plano pago`,
            destino: 'subscriptions' as const
          },
          {
            id: 'lucro',
            icone: 'trend' as const,
            rotulo: dados.profitBrl < 0 ? 'Prejuízo do mês' : 'Lucro real do mês',
            valor: brl(dados.profitBrl),
            detalhe: `Gastos ${brl(dados.aiCostProjectedBrl + dados.fixedCostsBrl)} (IA e fixos)`,
            destino: 'subscriptions' as const,
            tom: dados.profitBrl < 0 ? ('negativo' as const) : ('lucro' as const)
          },
          {
            id: 'contas',
            icone: 'users' as const,
            rotulo: 'Em teste grátis',
            valor: String(dados.counts.trial),
            detalhe: `${dados.counts.inactive} inativa${dados.counts.inactive === 1 ? '' : 's'}`,
            destino: 'subscriptions' as const
          },
          {
            id: 'ia',
            icone: 'sparkles' as const,
            rotulo: 'IA no mês',
            valor: brl(dados.aiCostBrl),
            detalhe: `Previsão: ${brl(dados.aiCostProjectedBrl)}`,
            destino: 'ai-costs' as const
          }
        ]
      : []),
    ...(chamadosAbertos !== null
      ? [
          {
            id: 'chamados',
            icone: 'chat' as const,
            rotulo: 'Chamados abertos',
            valor: String(chamadosAbertos),
            detalhe: chamadosAbertos ? 'Aguardando resposta da equipe' : 'Nenhum esperando',
            destino: 'support' as const,
            tom: chamadosAbertos ? ('alerta' as const) : undefined
          }
        ]
      : []),
    ...(errosRecentes !== null
      ? [
          {
            id: 'erros',
            icone: 'pulse' as const,
            rotulo: 'Erros em 24 horas',
            valor: String(errosRecentes),
            detalhe: errosRecentes ? 'Veja em Erros do sistema' : 'Tudo tranquilo',
            destino: 'errors' as const,
            tom: errosRecentes ? ('alerta' as const) : undefined
          }
        ]
      : [])
  ];

  return (
    <section className="adm-inicio" aria-label="Início">
      {erro && (
        <p className="admin-error" role="alert">
          {erro}
        </p>
      )}
      {verPlanos && !dados && !erro && <p className="admin-empty ui-loading">Carregando…</p>}
      {cartoes.length > 0 && (
        <ul className="adm-cartoes">
          {cartoes.map((cartao) => (
            <li key={cartao.id}>
              <button
                type="button"
                className={`adm-cartao${cartao.tom ? ` is-${cartao.tom}` : ''}`}
                onClick={() => onIr(cartao.destino)}
              >
                <span className="adm-cartao-icone" aria-hidden="true">
                  <Icon name={cartao.icone} />
                </span>
                <strong>{cartao.valor}</strong>
                <span className="adm-cartao-rotulo">{cartao.rotulo}</span>
                <small>{cartao.detalhe}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {dados && (
        <div className="adm-graficos adm-inicio-graficos">
          {dados.history.length > 0 && <HistoricoMensal data={dados} compacto />}
          <PizzaPlanos data={dados} />
        </div>
      )}
    </section>
  );
}
