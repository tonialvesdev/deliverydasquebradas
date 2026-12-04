import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { variacao, type ResumoDoInicio } from '../../utils/inicioDoDia';
import { Icon } from '../Icon';

/**
 * Aba "Hoje" do gestor: o dia comparado com o mesmo dia da semana passada (até a mesma hora), o mês contra o mesmo
 * período do mês anterior, os pedidos dos últimos 7 dias e os itens fora do cardápio. Atualiza a cada 2 minutos.
 */

const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const DIA_DA_SEMANA = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');

function Comparacao({
  atual,
  antes,
  texto,
  vazio,
  inverter = false
}: {
  atual: number;
  antes: number;
  texto: string;
  /** Texto quando não há base para comparar. */
  vazio: string;
  inverter?: boolean;
}) {
  const porcento = variacao(atual, antes);
  if (porcento === null) return <small className="gestor-hoje-comp">{vazio}</small>;
  const subiu = porcento > 0;
  const bom = inverter ? !subiu : subiu;
  return (
    <small className={`gestor-hoje-comp ${porcento === 0 ? '' : bom ? 'is-bom' : 'is-ruim'}`}>
      {porcento === 0 ? '=' : subiu ? '↑' : '↓'} {Math.abs(porcento)}% vs. {texto}
    </small>
  );
}

export function GestorHoje({ itensFora, onOpenMenu }: { itensFora: number; onOpenMenu: () => void }) {
  const [resumo, setResumo] = useState<ResumoDoInicio | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .inicioDoDia()
        .then((dados) => {
          if (!ativo) return;
          setResumo(dados);
          setErro('');
        })
        .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.'));
    void carregar();
    const id = window.setInterval(() => document.visibilityState === 'visible' && void carregar(), 120_000);
    return () => {
      ativo = false;
      window.clearInterval(id);
    };
  }, []);

  if (erro && !resumo) return <p className="gestor-vazio gestor-hoje-erro">{erro}</p>;
  if (!resumo) return <p className="gestor-vazio">Carregando…</p>;
  const diaSemana = new Date().toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'America/Sao_Paulo' });
  const maior = Math.max(1, ...resumo.dias.map((dia) => dia.vendas));
  const { hoje, semanaPassada, mes, mesAnterior } = resumo;
  return (
    <section className="gestor-hoje" aria-label="Resumo de hoje">
      <div className="gestor-hoje-numeros">
        <article className="is-destaque">
          <span>Vendas de hoje</span>
          <strong>{reais(hoje.vendas)}</strong>
          <Comparacao
            atual={hoje.vendas}
            antes={semanaPassada.vendas}
            texto={`${diaSemana} passada`}
            vazio={`Sem vendas na ${diaSemana} passada para comparar`}
          />
        </article>
        <article>
          <span>Pedidos de hoje</span>
          <strong>{hoje.pedidos}</strong>
          <small className="gestor-hoje-comp">
            {semanaPassada.pedidos
              ? `${hoje.pedidos - semanaPassada.pedidos >= 0 ? '↑' : '↓'} ${Math.abs(hoje.pedidos - semanaPassada.pedidos)} vs. ${diaSemana} passada`
              : `Sem pedidos na ${diaSemana} passada para comparar`}
          </small>
        </article>
        <article>
          <span>Vendas do mês</span>
          <strong>{reais(mes.vendas)}</strong>
          <Comparacao
            atual={mes.vendas}
            antes={mesAnterior.vendas}
            texto="mesmo período do mês passado"
            vazio="Sem vendas no mês passado para comparar"
          />
        </article>
        <article>
          <span>Tempo médio de preparo</span>
          <strong>{hoje.preparoMedio !== null ? `${hoje.preparoMedio} min` : '—'}</strong>
          {hoje.preparoMedio !== null && semanaPassada.preparoMedio !== null ? (
            <small
              className={`gestor-hoje-comp ${hoje.preparoMedio <= semanaPassada.preparoMedio ? 'is-bom' : 'is-ruim'}`}
            >
              {hoje.preparoMedio === semanaPassada.preparoMedio
                ? `= ${diaSemana} passada`
                : `${hoje.preparoMedio < semanaPassada.preparoMedio ? '↓' : '↑'} ${Math.abs(hoje.preparoMedio - semanaPassada.preparoMedio)} min vs. ${diaSemana} passada`}
            </small>
          ) : (
            <small className="gestor-hoje-comp">Aparece com pedidos concluídos</small>
          )}
        </article>
      </div>

      <div className="gestor-hoje-baixo">
        <article className="gestor-hoje-grafico">
          <header>
            <strong>Vendas por dia</strong>
            <small>Últimos 7 dias</small>
          </header>
          <ol>
            {resumo.dias.map((dia, indice) => (
              <li key={dia.dia} className={indice === resumo.dias.length - 1 ? 'is-hoje' : ''}>
                <span className="gestor-hoje-barra" title={`${reais(dia.vendas)} · ${dia.pedidos} pedidos`}>
                  <i style={{ height: `${Math.max(4, (dia.vendas / maior) * 100)}%` }} />
                </span>
                <small>{indice === resumo.dias.length - 1 ? 'hoje' : DIA_DA_SEMANA(dia.dia)}</small>
              </li>
            ))}
          </ol>
        </article>
        <article className="gestor-hoje-cardapio">
          <header>
            <strong>Cardápio</strong>
          </header>
          {itensFora ? (
            <>
              <p>
                <span className="gestor-sinal is-amarelo">
                  {itensFora === 1 ? '1 item pausado ou esgotado' : `${itensFora} itens pausados ou esgotados`}
                </span>
              </p>
              <button type="button" onClick={onOpenMenu}>
                <Icon name="utensils" />
                Ver e reativar
              </button>
            </>
          ) : (
            <p>
              <span className="gestor-sinal is-verde">✓ Tudo disponível no cardápio</span>
            </p>
          )}
        </article>
      </div>
    </section>
  );
}
