import { useEffect, useState } from 'react';
import { api, type ProvasDaEntrega } from '../../services/api/client';

/**
 * Central · contestação do cliente: as provas da entrega (quando chegou, quanto esperou, foto e distância do
 * endereço) e a decisão. Regra combinada com o dono: com provas, o cliente não recebe de volta e o entregador recebe
 * a viagem; sem provas, o DDQ reembolsa; erro do entregador, reembolso e débito para ele.
 */

const hora = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    : '—';
const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const DECISOES: { id: ProvasDaEntrega['recomendacao']; nome: string; explica: string }[] = [
  { id: 'manter', nome: 'Manter (sem reembolso)', explica: 'Há provas de que o entregador foi e esperou.' },
  { id: 'reembolso_ddq', nome: 'Reembolsar pelo DDQ', explica: 'Faltam provas. Quem paga é o DDQ, nunca o entregador.' },
  {
    id: 'reembolso_debito',
    nome: 'Reembolsar e debitar o entregador',
    explica: 'O entregador errou (endereço errado, não esperou). O valor vira débito dele.'
  }
];

export function ProvasDaContestacao({ conversaId }: { conversaId: string }) {
  const [provas, setProvas] = useState<ProvasDaEntrega | null>(null);
  const [erro, setErro] = useState('');
  const [decidindo, setDecidindo] = useState(false);
  useEffect(() => {
    let ativo = true;
    setProvas(null);
    api
      .provasDaContestacao(conversaId)
      .then(({ provas: dados }) => ativo && setProvas(dados))
      .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.'));
    return () => {
      ativo = false;
    };
  }, [conversaId]);

  if (erro && !provas) return <p className="mkt-erro">{erro}</p>;
  if (!provas) return null;
  const decidir = async (decisao: ProvasDaEntrega['recomendacao']) => {
    setDecidindo(true);
    setErro('');
    try {
      setProvas((await api.decidirContestacao(conversaId, decisao)).provas);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível decidir.');
    } finally {
      setDecidindo(false);
    }
  };
  const decidida = DECISOES.find((item) => item.id === provas.decisao?.decisao);
  return (
    <section className="cnv-provas" aria-label="Provas da entrega">
      <header>
        <strong>Provas da entrega</strong>
        <span className={`ctt-selo ${provas.comProvas ? 'is-ok' : 'is-novo'}`}>
          {provas.comProvas ? 'Com provas' : 'Provas incompletas'}
        </span>
      </header>
      <dl>
        <div>
          <dt>Situação</dt>
          <dd>{provas.tipo === 'recusou' ? 'Cliente recusou o pedido' : 'Cliente não atendeu'}</dd>
        </div>
        <div>
          <dt>Chegou no endereço</dt>
          <dd>{hora(provas.chegouEm)}</dd>
        </div>
        {provas.esperouDesde && (
          <div>
            <dt>Esperou desde</dt>
            <dd>{hora(provas.esperouDesde)}</dd>
          </div>
        )}
        <div>
          <dt>Foto</dt>
          <dd>
            {hora(provas.fotoEm)}{' '}
            <a href={`/api/rede/ausencia/${encodeURIComponent(provas.publicToken)}/foto`} target="_blank" rel="noreferrer">
              ver
            </a>
          </dd>
        </div>
        <div>
          <dt>Distância do endereço</dt>
          <dd>{provas.distanciaM !== undefined ? `${provas.distanciaM} m` : 'sem localização'}</dd>
        </div>
        <div>
          <dt>Pedido</dt>
          <dd>
            {reais(provas.total)} · {provas.entregador}
          </dd>
        </div>
      </dl>
      <p className="cnv-provas-aviso">
        O cliente viu no checkout e no acompanhamento que o entregador não sobe em apartamentos ou prédios.
      </p>
      {decidida ? (
        <p className="cnv-provas-decidida">
          Decidido: <b>{decidida.nome}</b> · {provas.decisao!.por}
          {provas.decisao!.decisao !== 'manter' && ' · faça o reembolso ao cliente pelo meio que ele pagou.'}
        </p>
      ) : (
        <div className="cnv-provas-decisoes">
          {DECISOES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === provas.recomendacao ? 'is-recomendada' : ''}
              disabled={decidindo}
              onClick={() => void decidir(item.id)}
            >
              <b>
                {item.nome}
                {item.id === provas.recomendacao && <em>recomendado</em>}
              </b>
              <small>{item.explica}</small>
            </button>
          ))}
        </div>
      )}
      {erro && <p className="mkt-erro">{erro}</p>}
    </section>
  );
}
