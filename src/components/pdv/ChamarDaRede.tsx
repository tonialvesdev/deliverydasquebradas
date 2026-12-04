import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ChamadaDaRede } from '../../services/api/client';
import type { PdvOrder } from './types';
import { ConversaRede, useConversa } from '../chat/ConversaRede';

/**
 * Entregador da rede do Delivery das Quebradas para um pedido de entrega. Antes de chamar, mostra quantos estão
 * disponíveis; sem ninguém, diz isso com todas as letras (nada é prometido) e oferece tentar de novo ou aguardar.
 */
/** "Chamar sozinho": o pedido de entrega chama a rede ao entrar em preparo. Vale para a loja toda. */
function ChamarSozinho() {
  const [ligado, setLigado] = useState<boolean | null>(null);
  useEffect(() => {
    api
      .redeAutomatica()
      .then((resposta) => setLigado(resposta.automatico))
      .catch(() => undefined);
  }, []);
  if (ligado === null) return null;
  return (
    <label className="pdv-rede-auto">
      <input
        type="checkbox"
        checked={ligado}
        onChange={(evento) => {
          const novo = evento.target.checked;
          setLigado(novo);
          void api.mudarRedeAutomatica(novo).catch(() => setLigado(!novo));
        }}
      />
      Chamar sozinho quando o pedido entrar em preparo
    </label>
  );
}

/** Conversa da loja com o entregador da rede deste pedido. */
function ConversaComEntregador({ pedido, nome }: { pedido: string; nome: string }) {
  const [aberta, setAberta] = useState(false);
  const { dados, recarregar } = useConversa(() => api.conversaDaLoja(pedido, aberta), true, aberta ? 4000 : 15_000);
  const naoLidas = aberta ? 0 : (dados?.naoLidas ?? 0);
  if (!aberta)
    return (
      <button type="button" className="pdv-rede-link pdv-rede-conversar" onClick={() => setAberta(true)}>
        Conversar com {nome.split(' ')[0]}
        {naoLidas > 0 && <em>{naoLidas}</em>}
      </button>
    );
  return (
    <div className="pdv-rede-conversa">
      <div className="pdv-rede-conversa-topo">
        <strong>Conversa com {nome.split(' ')[0]}</strong>
        <button type="button" onClick={() => setAberta(false)}>
          Fechar
        </button>
      </div>
      <ConversaRede
        conversa={dados}
        meuPapel="loja"
        rapidas={['O pedido está pronto', 'Mais 5 minutos', 'Retire no balcão']}
        vazio="Mande uma mensagem para o entregador."
        fechada="A conversa fecha 1 hora depois da entrega."
        aoEnviar={async (texto) => {
          await api.enviarMensagemDaLoja(pedido, texto);
          await recarregar();
        }}
      />
    </div>
  );
}

export function ChamarDaRede({ order }: { order: PdvOrder }) {
  const id = order.storefrontOrderId!;
  const [chamada, setChamada] = useState<ChamadaDaRede | null>(null);
  const [indo, setIndo] = useState(false);
  const [erro, setErro] = useState('');
  const [aguardando, setAguardando] = useState(false);
  const montado = useRef(true);

  const carregar = useCallback(async () => {
    try {
      const nova = await api.redeDoPedido(id);
      if (montado.current) setChamada(nova);
    } catch {
      /* sem rede no momento: tenta na próxima */
    }
  }, [id]);

  useEffect(() => {
    montado.current = true;
    void carregar();
    return () => {
      montado.current = false;
    };
  }, [carregar, order.courierId, order.stage]);

  // Enquanto procura ou o entregador está a caminho, acompanha a cada 3 s.
  const acompanhando = chamada?.situacao === 'procurando' || chamada?.situacao === 'aceita';
  useEffect(() => {
    if (!acompanhando) return;
    const intervalo = window.setInterval(() => void carregar(), 3000);
    return () => window.clearInterval(intervalo);
  }, [acompanhando, carregar]);

  const chamar = useCallback(async () => {
    setIndo(true);
    setErro('');
    try {
      setChamada(await api.chamarRede(id));
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível chamar.');
    } finally {
      setIndo(false);
    }
  }, [id]);

  // "Aguardar": tenta de novo a cada 20 s até achar alguém (ou a loja desistir).
  useEffect(() => {
    if (!aguardando || chamada?.situacao !== 'sem_entregador') return;
    const intervalo = window.setInterval(() => void chamar(), 20_000);
    return () => window.clearInterval(intervalo);
  }, [aguardando, chamada?.situacao, chamar]);
  useEffect(() => {
    if (chamada?.situacao === 'procurando' || chamada?.situacao === 'aceita') setAguardando(false);
  }, [chamada?.situacao]);

  const cancelar = async () => {
    setIndo(true);
    setErro('');
    try {
      await api.cancelarRede(id);
      setAguardando(false);
      await carregar();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível cancelar.');
    } finally {
      setIndo(false);
    }
  };

  if (!chamada) return null;
  const temMotoboyProprio =
    Boolean(order.courierId) && chamada.situacao !== 'aceita' && chamada.situacao !== 'entregue';
  const situacao = chamada.situacao;
  return (
    <div className="pdv-rede" aria-live="polite">
      <strong>Entregador da rede</strong>
      {situacao === 'entregue' && <p>Entregue por {chamada.entregador?.nome}.</p>}
      {situacao === 'entregue' && (
        <div className="pdv-rede-nota" role="group" aria-label="Avaliar o entregador">
          <small>{chamada.notaDaLoja ? 'Sua nota para o entregador' : 'Como foi o entregador?'}</small>
          <span>
            {[1, 2, 3, 4, 5].map((nota) => (
              <button
                key={nota}
                type="button"
                className={nota <= (chamada.notaDaLoja ?? 0) ? 'is-on' : ''}
                aria-label={`${nota} de 5 estrelas`}
                disabled={Boolean(chamada.notaDaLoja) || indo}
                onClick={() => {
                  setIndo(true);
                  setErro('');
                  void api
                    .avaliarEntregador(id, nota)
                    .then(setChamada)
                    .catch((falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível avaliar.'))
                    .finally(() => setIndo(false));
                }}
              >
                ★
              </button>
            ))}
          </span>
        </div>
      )}
      {(situacao === 'aceita' || situacao === 'entregue') && (
        <ConversaComEntregador pedido={id} nome={chamada.entregador?.nome ?? 'o entregador'} />
      )}
      {situacao === 'aceita' && (
        <>
          <p>
            <b>{chamada.entregador?.nome}</b> aceitou · {chamada.entregador?.etapa}
          </p>
          <button type="button" className="pdv-rede-link" onClick={() => void cancelar()} disabled={indo}>
            Cancelar chamada
          </button>
        </>
      )}
      {situacao === 'procurando' && (
        <>
          <p>
            Procurando entregador… <small>(tentativa {chamada.tentativas})</small>
          </p>
          <button type="button" className="pdv-rede-link" onClick={() => void cancelar()} disabled={indo}>
            Cancelar
          </button>
        </>
      )}
      {situacao === 'sem_entregador' && (
        <>
          <p className="pdv-rede-sem">
            Nenhum entregador disponível agora.
            {aguardando && ' Tentando de novo a cada 20 segundos…'}
          </p>
          <div className="pdv-rede-acoes">
            <button type="button" onClick={() => void chamar()} disabled={indo}>
              Tentar de novo
            </button>
            {!aguardando && (
              <button type="button" onClick={() => setAguardando(true)} disabled={indo}>
                Aguardar
              </button>
            )}
          </div>
          <small>Ou escolha um motoboy próprio acima.</small>
        </>
      )}
      {(situacao === 'nenhuma' || situacao === 'cancelada') &&
        (temMotoboyProprio ? (
          <small>Este pedido já está com um motoboy próprio.</small>
        ) : (
          <>
            <small>
              {chamada.disponiveis === undefined
                ? ''
                : chamada.disponiveis === 0
                  ? 'Nenhum disponível perto da loja agora.'
                  : chamada.disponiveis === 1
                    ? '1 disponível perto da loja agora.'
                    : `${chamada.disponiveis} disponíveis perto da loja agora.`}
            </small>
            <button type="button" className="pdv-rede-chamar" onClick={() => void chamar()} disabled={indo}>
              {indo ? 'Chamando…' : 'Chamar entregador da rede'}
            </button>
          </>
        ))}
      <ChamarSozinho />
      {erro && (
        <small className="pdv-rede-erro" role="alert">
          {erro}
        </small>
      )}
    </div>
  );
}
