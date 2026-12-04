import { useCallback, useEffect, useState } from 'react';
import { api, type FichaDoEntregador, type RedeItemDaFila } from '../../services/api/client';
import {
  documentoAtual,
  documentosExigidos,
  idade,
  NOME_ACAO,
  NOME_DIA,
  DOCUMENTOS_COM_VALIDADE,
  NOME_DOCUMENTO,
  NOME_SITUACAO,
  NOME_TURNO,
  NOME_VEICULO,
  type AcaoCentral,
  type EntregadorRede,
  type SituacaoRede,
  type TipoDocumento
} from '../../utils/redeEntregadores';
import './central-rede.css';

const FILAS: SituacaoRede[] = ['em_analise', 'pendente', 'aprovado', 'suspenso', 'recusado', 'rascunho'];
const NOME_FILA: Record<SituacaoRede, string> = { ...NOME_SITUACAO, rascunho: 'Incompletos', pendente: 'Correção' };
const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : 'Algo deu errado.');
const quando = (iso?: string) => {
  if (!iso) return '';
  const minutos = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutos < 60) return `há ${Math.max(1, minutos)} min`;
  if (minutos < 24 * 60) return `há ${Math.round(minutos / 60)} h`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
};
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

/** Um documento: abre por link de 5 minutos (fica registrado quem viu) e é conferido um a um. */
function Documento({
  entregador,
  tipo,
  podeConferir,
  aoMudar
}: {
  entregador: EntregadorRede;
  tipo: TipoDocumento;
  podeConferir: boolean;
  aoMudar: () => void;
}) {
  const documento = documentoAtual(entregador, tipo);
  const [url, setUrl] = useState('');
  const [reprovando, setReprovando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [validoAte, setValidoAte] = useState('');
  useEffect(() => {
    setUrl('');
    setReprovando(false);
    setMotivo('');
    setValidoAte('');
  }, [documento?.arquivo]);
  if (!documento)
    return (
      <article className="rede-doc is-faltando">
        <div className="rede-doc-imagem">Ainda não enviado</div>
        <footer>
          <b>{NOME_DOCUMENTO[tipo]}</b>
        </footer>
      </article>
    );
  const abrir = async () => {
    setErro('');
    try {
      setUrl((await api.redeLinkDocumento(entregador.id, documento.arquivo)).url);
    } catch (falha) {
      setErro(mensagem(falha));
    }
  };
  const comValidade = DOCUMENTOS_COM_VALIDADE.includes(tipo);
  // Aprovado: a Central confere só a renovação de um documento que vence.
  const liberado =
    podeConferir && (entregador.situacao === 'em_analise' || (comValidade && documento.situacao === 'enviado'));
  const conferir = async (situacao: 'aprovado' | 'reprovado') => {
    setErro('');
    if (situacao === 'aprovado' && comValidade && !validoAte)
      return setErro('Informe até quando o documento vale (está no próprio documento).');
    try {
      await api.redeConferirDocumento(entregador.id, documento.arquivo, situacao, motivo, validoAte || undefined);
      aoMudar();
    } catch (falha) {
      setErro(mensagem(falha));
    }
  };
  return (
    <article className={`rede-doc is-${documento.situacao}`}>
      <div className="rede-doc-imagem">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" title="Abrir em tamanho real">
            <img src={url} alt={NOME_DOCUMENTO[tipo]} onError={() => setUrl('')} />
          </a>
        ) : (
          <button type="button" onClick={() => void abrir()}>
            Ver foto
            <small>O link vale 5 minutos e fica registrado quem abriu.</small>
          </button>
        )}
      </div>
      <footer>
        <span>
          <b>{NOME_DOCUMENTO[tipo]}</b>
          {tipo === 'cnh' && entregador.veiculo === 'moto' && (
            <small>EAR declarada: {entregador.cnhEar ? 'sim' : 'não'}</small>
          )}
          {documento.situacao === 'reprovado' && <small className="is-erro">Reprovado: {documento.motivo}</small>}
          {documento.situacao === 'aprovado' && (
            <small className="is-ok">
              Conferido{documento.validoAte ? ` · vale até ${documento.validoAte.split('-').reverse().join('/')}` : ''}
            </small>
          )}
        </span>
        {liberado && !reprovando && comValidade && documento.situacao !== 'aprovado' && (
          <label className="rede-doc-validade">
            <small>Vale até</small>
            <input type="date" value={validoAte} onChange={(e) => setValidoAte(e.target.value)} />
          </label>
        )}
        {liberado && !reprovando && (
          <span className="rede-doc-acoes">
            <button
              type="button"
              className={documento.situacao === 'aprovado' ? 'is-sim' : ''}
              aria-pressed={documento.situacao === 'aprovado'}
              onClick={() => void conferir('aprovado')}
            >
              ✓ Confere
            </button>
            <button type="button" onClick={() => setReprovando(true)}>
              Reprovar
            </button>
          </span>
        )}
      </footer>
      {reprovando && (
        <div className="rede-doc-motivo">
          <input
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="O que está errado? Ex.: foto escura"
            aria-label={`Motivo para reprovar ${NOME_DOCUMENTO[tipo]}`}
            autoFocus
          />
          <button type="button" onClick={() => setReprovando(false)}>
            Cancelar
          </button>
          <button type="button" className="is-perigo" onClick={() => void conferir('reprovado')}>
            Reprovar
          </button>
        </div>
      )}
      {erro && (
        <p className="rede-erro" role="alert">
          {erro}
        </p>
      )}
    </article>
  );
}

const ACOES_POR_SITUACAO: Partial<Record<SituacaoRede, AcaoCentral[]>> = {
  em_analise: ['recusar', 'pedir_correcao', 'aprovar'],
  pendente: ['recusar'],
  aprovado: ['suspender'],
  suspenso: ['reativar']
};
const PEDE_MOTIVO: AcaoCentral[] = ['recusar', 'pedir_correcao', 'suspender'];

function Detalhe({ id, aoMudarFila }: { id: string; aoMudarFila: () => void }) {
  const [entregador, setEntregador] = useState<EntregadorRede | null>(null);
  const [erro, setErro] = useState('');
  const [acao, setAcao] = useState<AcaoCentral | null>(null);
  const [motivo, setMotivo] = useState('');
  const [aviso, setAviso] = useState('');
  const carregar = useCallback(() => {
    api
      .redeEntregador(id)
      .then(setEntregador)
      .catch((falha) => setErro(mensagem(falha)));
  }, [id]);
  useEffect(() => {
    setEntregador(null);
    setErro('');
    setAcao(null);
    setAviso('');
    carregar();
  }, [carregar]);
  if (erro && !entregador)
    return (
      <p className="rede-erro" role="alert">
        {erro}
      </p>
    );
  if (!entregador) return <p className="rede-vazio">Carregando cadastro…</p>;
  const executar = async (escolhida: AcaoCentral) => {
    if (PEDE_MOTIVO.includes(escolhida) && acao !== escolhida) {
      setAcao(escolhida);
      setMotivo('');
      return;
    }
    setErro('');
    try {
      const { situacao } = await api.redeAcao(entregador.id, escolhida, motivo);
      setAviso(`${NOME_ACAO[escolhida]}: feito. Agora o cadastro está "${NOME_SITUACAO[situacao]}".`);
      setAcao(null);
      carregar();
      aoMudarFila();
    } catch (falha) {
      setErro(mensagem(falha));
    }
  };
  const anos = idade(entregador.nascimento, new Date().toISOString().slice(0, 10));
  const acoes = ACOES_POR_SITUACAO[entregador.situacao] ?? [];
  // Aprovar só depois de cada documento exigido estar aprovado (o servidor confere o mesmo).
  const docsPendentes = documentosExigidos(entregador.veiculo).filter(
    (tipo) => documentoAtual(entregador, tipo)?.situacao !== 'aprovado'
  );
  const exigidos = documentosExigidos(entregador.veiculo);
  return (
    <section className="rede-detalhe" aria-label={`Cadastro de ${entregador.nome}`}>
      <header className="rede-detalhe-topo">
        <div>
          <h2>{entregador.nome}</h2>
          <p>
            {NOME_SITUACAO[entregador.situacao]}
            {entregador.enviadoEm ? ` · enviado ${dataHora(entregador.enviadoEm)}` : ''} · CPF {entregador.cpf || '—'} ·{' '}
            {entregador.telefone || 'sem celular'}
          </p>
          {entregador.contaGestor && <span className="rede-teste">Cadastro de teste (conta do gestor)</span>}
        </div>
        {acoes.length > 0 && (
          <div className="rede-acoes">
            {acoes.map((item) => (
              <button
                key={item}
                type="button"
                className={
                  item === 'aprovar' || item === 'reativar'
                    ? 'is-principal'
                    : item === 'recusar' || item === 'suspender'
                      ? 'is-perigo'
                      : ''
                }
                onClick={() => void executar(item)}
                disabled={item === 'aprovar' && docsPendentes.length > 0}
                title={
                  item === 'aprovar' && docsPendentes.length
                    ? `Confira e aprove antes: ${docsPendentes.map((tipo) => NOME_DOCUMENTO[tipo]).join(', ')}`
                    : undefined
                }
              >
                {NOME_ACAO[item]}
              </button>
            ))}
          </div>
        )}
        {acoes.includes('aprovar') && docsPendentes.length > 0 && (
          <p className="rede-nota rede-aprovar-dica">
            Para aprovar, confira e aprove cada documento abaixo
            {entregador.documentos.length === 0 ? ' (o entregador ainda não enviou as fotos)' : ''}.
          </p>
        )}
      </header>
      {acao && (
        <div className="rede-motivo">
          <label>
            <span>
              {acao === 'pedir_correcao'
                ? 'O que o entregador precisa corrigir? (ele vê esta mensagem)'
                : `Motivo para ${NOME_ACAO[acao].toLowerCase()} (o entregador vê)`}
            </span>
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} autoFocus />
          </label>
          <div>
            <button type="button" onClick={() => setAcao(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className={acao === 'pedir_correcao' ? 'is-principal' : 'is-perigo'}
              onClick={() => void executar(acao)}
            >
              {NOME_ACAO[acao]}
            </button>
          </div>
        </div>
      )}
      {aviso && (
        <p className="rede-aviso" role="status">
          {aviso}
        </p>
      )}
      {erro && (
        <p className="rede-erro" role="alert">
          {erro}
        </p>
      )}
      {entregador.motivo && entregador.situacao !== 'aprovado' && (
        <p className="rede-motivo-atual">
          <b>Mensagem ao entregador:</b> {entregador.motivo}
        </p>
      )}
      {(entregador.situacao === 'aprovado' || entregador.situacao === 'suspenso') && (
        <FichaDeTrabalho id={entregador.id} />
      )}
      <dl className="rede-ficha">
        <div>
          <dt>Veículo</dt>
          <dd>
            {entregador.veiculo ? NOME_VEICULO[entregador.veiculo] : '—'}
            {entregador.placa ? ` · ${entregador.placa}` : ''}
          </dd>
        </div>
        <div>
          <dt>Onde quer rodar</dt>
          <dd>
            {entregador.bairros.join(', ') || '—'}
            {entregador.cidade ? ` · ${entregador.cidade}/${entregador.uf}` : ''}
          </dd>
        </div>
        <div>
          <dt>Quando</dt>
          <dd>
            {entregador.dias.map((dia) => NOME_DIA[dia]).join(', ') || '—'}
            {entregador.turnos.length ? ` · ${entregador.turnos.map((turno) => NOME_TURNO[turno]).join(', ')}` : ''}
          </dd>
        </div>
        <div>
          <dt>Idade</dt>
          <dd>{Number.isNaN(anos) ? '—' : `${anos} anos`}</dd>
        </div>
      </dl>
      <div className="rede-docs">
        {exigidos.length ? (
          exigidos.map((tipo) => (
            <Documento
              key={tipo}
              entregador={entregador}
              tipo={tipo}
              podeConferir={entregador.situacao === 'em_analise' || entregador.situacao === 'aprovado'}
              aoMudar={carregar}
            />
          ))
        ) : (
          <p className="rede-vazio">O entregador ainda não escolheu o veículo.</p>
        )}
      </div>
      <section className="rede-historico" aria-label="Histórico">
        <h3>Histórico</h3>
        <ol>
          {[...entregador.historico].reverse().map((evento, posicao) => (
            <li key={`${evento.em}-${posicao}`}>
              <b>{dataHora(evento.em)}</b> {evento.por === 'entregador' ? 'Entregador' : evento.por}: {evento.acao}
              {evento.detalhe ? ` (${evento.detalhe})` : ''}
            </li>
          ))}
        </ol>
      </section>
    </section>
  );
}

/** Central DDQ · verificação dos entregadores da rede: fila por situação e o cadastro aberto ao lado. */
const emReais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Entregador aprovado: como ele está trabalhando nos últimos 30 dias. */
function FichaDeTrabalho({ id }: { id: string }) {
  const [ficha, setFicha] = useState<FichaDoEntregador | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    setFicha(null);
    api
      .redeFicha(id)
      .then(setFicha)
      .catch((falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.'));
  }, [id]);
  if (erro) return <p className="rede-erro">{erro}</p>;
  if (!ficha) return <p className="rede-nota">Carregando o trabalho…</p>;
  const { ultimos30 } = ficha;
  return (
    <section className="rede-trabalho" aria-label="Trabalho nos últimos 30 dias">
      <div className="rede-trabalho-numeros">
        <div>
          <strong>{ultimos30.entregas}</strong>
          <span>entregas (30 dias)</span>
        </div>
        <div>
          <strong>{emReais(ultimos30.ganhosCentavos)}</strong>
          <span>repasses (30 dias)</span>
        </div>
        <div>
          <strong>{ultimos30.taxaDeAceite === null ? '—' : `${ultimos30.taxaDeAceite}%`}</strong>
          <span>
            aceite · {ultimos30.ofertas} ofertas, {ultimos30.recusadas} recusadas, {ultimos30.expiradas} sem resposta
          </span>
        </div>
        <div>
          <strong>{ficha.nota.media === null ? '—' : `★ ${ficha.nota.media.toLocaleString('pt-BR')}`}</strong>
          <span>
            nota · {ficha.nota.lojas} de lojas, {ficha.nota.clientes} de clientes
          </span>
        </div>
        <div>
          <strong className={ficha.online ? 'is-online' : ''}>{ficha.online ? 'Online' : 'Offline'}</strong>
          <span>{ficha.vistoEm ? `localização ${dataHora(ficha.vistoEm)}` : 'sem localização ainda'}</span>
        </div>
      </div>
      {ficha.ultimas.length > 0 && (
        <ol className="rede-trabalho-ultimas">
          {ficha.ultimas.map((item) => (
            <li key={item.pedido}>
              <span>
                {item.loja} · {item.entregueEm ? dataHora(item.entregueEm) : ''}
              </span>
              <b>
                {item.kmEntrega.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km ·{' '}
                {emReais(item.repasseCentavos)}
              </b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function RedeEntregadoresPanel({ aoContar }: { aoContar?: (emAnalise: number) => void }) {
  const [fila, setFila] = useState<SituacaoRede>('em_analise');
  const [dados, setDados] = useState<{ contagem: Record<string, number>; lista: RedeItemDaFila[] } | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const carregar = useCallback(() => {
    api
      .redeFila(fila)
      .then((resposta) => {
        setDados(resposta);
        aoContar?.(resposta.contagem.em_analise ?? 0);
        setAberto((atual) => atual ?? resposta.lista[0]?.id ?? null);
      })
      .catch((falha) => setErro(mensagem(falha)));
  }, [fila, aoContar]);
  useEffect(() => {
    setAberto(null);
    carregar();
  }, [carregar]);
  return (
    <div className="rede-painel">
      <section className="rede-fila" aria-label="Fila de cadastros">
        <div className="rede-chips" role="tablist" aria-label="Situação">
          {FILAS.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={fila === item}
              className={fila === item ? 'is-ativo' : ''}
              onClick={() => setFila(item)}
            >
              {NOME_FILA[item]} {dados?.contagem[item] ?? ''}
            </button>
          ))}
        </div>
        {erro && (
          <p className="rede-erro" role="alert">
            {erro}
          </p>
        )}
        {dados && !dados.lista.length && <p className="rede-vazio">Nenhum cadastro nesta situação.</p>}
        <ul>
          {dados?.lista.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={aberto === item.id ? 'is-ativo' : ''}
                aria-current={aberto === item.id}
                onClick={() => setAberto(item.id)}
              >
                <span className="rede-avatar" aria-hidden="true">
                  {item.nome.charAt(0).toUpperCase()}
                </span>
                <span>
                  <strong>
                    {item.nome}
                    {item.teste && <em> teste</em>}
                  </strong>
                  <small>
                    {item.veiculo ? NOME_VEICULO[item.veiculo] : 'Sem veículo'}
                    {item.bairros.length ? ` · ${item.bairros.slice(0, 2).join(', ')}` : ''}
                  </small>
                </span>
                <small>{quando(item.enviadoEm ?? item.atualizadoEm)}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {aberto ? (
        <Detalhe id={aberto} aoMudarFila={carregar} />
      ) : (
        <p className="rede-vazio">Escolha um cadastro na fila.</p>
      )}
    </div>
  );
}

/** Cadastros por bairro: onde já há entregadores aprovados ou em análise. */
export function CoberturaRedePanel() {
  const [bairros, setBairros] = useState<
    { cidade: string; bairro: string; aprovados: number; emAnalise: number }[] | null
  >(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api
      .redeCobertura()
      .then(({ bairros: lista }) => setBairros(lista))
      .catch((falha) => setErro(mensagem(falha)));
  }, []);
  if (erro)
    return (
      <p className="rede-erro" role="alert">
        {erro}
      </p>
    );
  if (!bairros) return <p className="rede-vazio">Carregando…</p>;
  if (!bairros.length) return <p className="rede-vazio">Ainda não há cadastros enviados.</p>;
  const maior = Math.max(...bairros.map((item) => item.aprovados + item.emAnalise));
  return (
    <div className="rede-cobertura">
      <p className="rede-nota">
        Bairros que os entregadores escolheram no cadastro. Abra a rede numa região quando houver aprovados suficientes
        para os horários de pico.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Bairro</th>
            <th scope="col">Cidade</th>
            <th scope="col" className="is-numero">
              Aprovados
            </th>
            <th scope="col" className="is-numero">
              Em análise
            </th>
            <th scope="col">
              <span className="sr-only">Proporção</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {bairros.map((item) => (
            <tr key={`${item.cidade}-${item.bairro}`}>
              <td>{item.bairro}</td>
              <td>{item.cidade}</td>
              <td className="is-numero">{item.aprovados}</td>
              <td className="is-numero">{item.emAnalise}</td>
              <td className="rede-barra-celula">
                <span className="rede-barra" aria-hidden="true">
                  <i style={{ width: `${(item.aprovados / maior) * 100}%` }} />
                  <i className="is-analise" style={{ width: `${(item.emAnalise / maior) * 100}%` }} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
