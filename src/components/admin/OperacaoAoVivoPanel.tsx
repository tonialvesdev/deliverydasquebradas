import { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from 'react-leaflet';
import { divIcon, latLngBounds, type LatLngTuple } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api, type RedeAoVivo } from '../../services/api/client';
import { NOME_ETAPA, type EtapaEntrega } from '../../utils/despachoRede';
import './central-ao-vivo.css';

/**
 * Central · Operação ao vivo da rede: quem está online no mapa, o que precisa de alguém agora (sem entregador,
 * entrega parada), o que está andando e o que já foi entregue hoje. Atualiza a cada 5 segundos.
 */

type Chamada = RedeAoVivo['chamadas'][number];
const CENTRO_PADRAO: LatLngTuple = [-23.55, -46.63];
const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const haQuanto = (iso?: string) => {
  if (!iso) return '';
  const minutos = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutos < 1) return 'agora';
  if (minutos < 60) return `há ${minutos} min`;
  return `há ${Math.floor(minutos / 60)} h ${minutos % 60} min`;
};
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');
const etapa = (valor?: string) => (valor ? (NOME_ETAPA[valor as EtapaEntrega] ?? valor) : '');

const pino = (nome: string, ocupado: boolean) =>
  divIcon({
    className: `aov-pino ${ocupado ? 'is-ocupado' : 'is-livre'}`,
    html: `<span>${iniciais(nome)}</span>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });

function Enquadrar({ pontos }: { pontos: LatLngTuple[] }) {
  const mapa = useMap();
  useEffect(() => {
    if (!pontos.length) return;
    if (pontos.length === 1) mapa.setView(pontos[0], 14);
    else mapa.fitBounds(latLngBounds(pontos), { padding: [48, 48], maxZoom: 15 });
    // Só reenquadra quando entra ou sai alguém, não a cada passo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa, pontos.length]);
  return null;
}

function Contador({ valor, nome, tom }: { valor: number; nome: string; tom?: 'alerta' | 'ok' | 'vivo' }) {
  return (
    <div className={`aov-contador ${tom ? `is-${tom}` : ''} ${valor === 0 ? 'is-zero' : ''}`}>
      <strong>{valor}</strong>
      <span>{nome}</span>
    </div>
  );
}

function Linha({ chamada }: { chamada: Chamada }) {
  const urgente = chamada.situacao === 'sem_entregador' || chamada.parada;
  return (
    <li className={`aov-linha ${urgente ? 'is-urgente' : ''} is-${chamada.situacao}`}>
      <div>
        <strong>{chamada.loja}</strong>
        <small>
          {chamada.situacao === 'procurando' &&
            `Procurando · tentativa ${chamada.tentativas}${chamada.recusas ? ` · ${chamada.recusas} recusa(s)` : ''}`}
          {chamada.situacao === 'sem_entregador' &&
            `Ninguém disponível · ${chamada.tentativas} oferta(s) · ${haQuanto(chamada.atualizadaEm)}`}
          {chamada.situacao === 'aceita' &&
            `${chamada.entregador} · ${etapa(chamada.etapa)}${chamada.parada ? ` · parada ${haQuanto(chamada.atualizadaEm)}` : ''}`}
          {chamada.situacao === 'entregue' && `${chamada.entregador} · entregue ${haQuanto(chamada.atualizadaEm)}`}
          {chamada.situacao === 'cancelada' && (chamada.motivo ?? 'Cancelada')}
        </small>
      </div>
      <span className="aov-linha-valor">
        {chamada.kmEntrega.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km
        <b>{reais(chamada.repasseCentavos)}</b>
      </span>
    </li>
  );
}

export function OperacaoAoVivoPanel() {
  const [dados, setDados] = useState<RedeAoVivo | null>(null);
  const [erro, setErro] = useState('');
  const [atualizadoEm, setAtualizadoEm] = useState<number>(0);
  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .redeAoVivo()
        .then((novo) => {
          if (!ativo) return;
          setDados(novo);
          setErro('');
          setAtualizadoEm(Date.now());
        })
        .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível atualizar.'));
    void carregar();
    const id = window.setInterval(carregar, 5000);
    return () => {
      ativo = false;
      window.clearInterval(id);
    };
  }, []);
  const noMapa = useMemo(
    () =>
      (dados?.online ?? []).filter(
        (item): item is typeof item & { latitude: number; longitude: number } =>
          item.latitude !== undefined && item.longitude !== undefined
      ),
    [dados]
  );
  if (!dados)
    return erro ? (
      <p className="mkt-erro" role="alert">
        {erro}
      </p>
    ) : (
      <p className="mkt-vazio">Carregando a operação…</p>
    );

  const precisam = dados.chamadas.filter((item) => item.situacao === 'sem_entregador' || item.parada);
  const andando = dados.chamadas.filter(
    (item) => (item.situacao === 'procurando' || item.situacao === 'aceita') && !item.parada
  );
  const encerradas = dados.chamadas.filter((item) => item.situacao === 'entregue' || item.situacao === 'cancelada');
  const semPosicao = dados.online.length - noMapa.length;

  return (
    <div className="aov">
      <section className="aov-placar" aria-label="Agora na rede">
        <Contador valor={dados.resumo.online} nome="livres online" tom="vivo" />
        <Contador valor={dados.resumo.emEntrega} nome="em entrega" />
        <Contador valor={dados.resumo.procurando} nome="procurando" />
        <Contador valor={dados.resumo.semEntregador} nome="sem entregador" tom="alerta" />
        <Contador valor={dados.resumo.paradas} nome="paradas" tom="alerta" />
        <Contador valor={dados.resumo.entreguesHoje} nome="entregues hoje" tom="ok" />
      </section>

      <div className="aov-corpo">
        <div className="aov-mapa">
          <MapContainer center={CENTRO_PADRAO} zoom={12} scrollWheelZoom className="aov-mapa-leaflet">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <Enquadrar pontos={noMapa.map((item) => [item.latitude, item.longitude] as LatLngTuple)} />
            {noMapa.map((item) => (
              <Marker key={item.id} position={[item.latitude, item.longitude]} icon={pino(item.nome, item.ocupado)}>
                <Tooltip direction="top" offset={[0, -16]}>
                  <b>{item.nome}</b>
                  {item.teste ? ' (equipe)' : ''}
                  <br />
                  {item.ocupado ? etapa(item.etapa) : 'Livre'} · {haQuanto(item.em)}
                </Tooltip>
              </Marker>
            ))}
          </MapContainer>
          <div className="aov-legenda" aria-hidden="true">
            <span className="is-livre">Livre</span>
            <span className="is-ocupado">Em entrega</span>
          </div>
          {semPosicao > 0 && (
            <p className="aov-aviso-mapa">
              {semPosicao === 1
                ? '1 entregador online sem localização recente (não recebe ofertas).'
                : `${semPosicao} entregadores online sem localização recente (não recebem ofertas).`}
            </p>
          )}
          {!dados.online.length && <p className="aov-mapa-vazio">Ninguém online agora.</p>}
        </div>

        <aside className="aov-filas">
          <section aria-label="Precisa de você">
            <h3>
              Precisa de você <span className={precisam.length ? 'is-alerta' : ''}>{precisam.length}</span>
            </h3>
            {precisam.length ? (
              <ul>
                {precisam.map((item) => (
                  <Linha key={item.pedido} chamada={item} />
                ))}
              </ul>
            ) : (
              <p className="aov-tudo-certo">Tudo andando. Nenhuma entrega sem entregador ou parada.</p>
            )}
          </section>
          <section aria-label="Em andamento">
            <h3>
              Em andamento <span>{andando.length}</span>
            </h3>
            {andando.length ? (
              <ul>
                {andando.map((item) => (
                  <Linha key={item.pedido} chamada={item} />
                ))}
              </ul>
            ) : (
              <p className="aov-nada">Nenhuma chamada aberta.</p>
            )}
          </section>
          <details className="aov-hoje">
            <summary>
              Encerradas hoje <span>{encerradas.length}</span>
            </summary>
            {encerradas.length ? (
              <ul>
                {encerradas.map((item) => (
                  <Linha key={item.pedido} chamada={item} />
                ))}
              </ul>
            ) : (
              <p className="aov-nada">Nada ainda hoje.</p>
            )}
          </details>
          <p className="aov-rodape">
            {erro
              ? `Sem atualizar: ${erro}`
              : `Atualiza sozinho a cada 5 s · última ${haQuanto(new Date(atualizadoEm).toISOString())}`}
          </p>
        </aside>
      </div>
    </div>
  );
}
