import { useEffect, useState } from 'react';
import { api, type MargemDaRede } from '../../services/api/client';
import type { CampanhaDeFrete, ConfigDaRede, QuemPaga } from '../../utils/freteRede';
import './central-contatos.css';

/**
 * Central · Frete e repasse da rede (financeiro): a equipe ajusta o repasse, os adicionais de noite e chuva e a
 * gorjeta, cria campanhas de frete (com quem paga a diferença) e vê a margem das entregas dos últimos 30 dias.
 * Mudanças valem para as entregas novas; as anteriores guardam os valores do momento.
 */

const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const paraCentavos = (texto: string) => Math.round(Number(texto.replace(',', '.')) * 100);
const paraTexto = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',');
const QUEM: Record<QuemPaga, string> = { ddq: 'Delivery das Quebradas', loja: 'Loja', meio: 'Meio a meio' };

function Dinheiro({
  rotulo,
  valor,
  onChange
}: {
  rotulo: string;
  valor: number;
  onChange: (centavos: number) => void;
}) {
  const [texto, setTexto] = useState(paraTexto(valor));
  useEffect(() => setTexto(paraTexto(valor)), [valor]);
  return (
    <label className="frt-campo">
      <span>{rotulo}</span>
      <span className="frt-dinheiro">
        R$
        <input
          inputMode="decimal"
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          onBlur={() => {
            const centavos = paraCentavos(texto);
            if (Number.isFinite(centavos) && centavos >= 0) onChange(centavos);
            else setTexto(paraTexto(valor));
          }}
        />
      </span>
    </label>
  );
}

export function FreteRedePanel() {
  const [config, setConfig] = useState<ConfigDaRede | null>(null);
  const [campanhas, setCampanhas] = useState<CampanhaDeFrete[]>([]);
  const [margem, setMargem] = useState<MargemDaRede | null>(null);
  const [aviso, setAviso] = useState('');
  const [nova, setNova] = useState({
    nome: '',
    tipo: 'gratis' as 'gratis' | 'desconto',
    desconto: '3,00',
    quemPaga: 'ddq' as QuemPaga,
    de: '',
    ate: ''
  });

  const carregar = () => {
    void api.freteDaRede().then((dados) => {
      setConfig(dados.config);
      setCampanhas(dados.campanhas);
    });
    void api
      .margemDaRede()
      .then(setMargem)
      .catch(() => undefined);
  };
  useEffect(carregar, []);

  if (!config) return <p className="mkt-vazio">Carregando…</p>;
  const mudar = (parcial: Partial<ConfigDaRede>) => setConfig({ ...config, ...parcial });
  const salvar = async () => {
    setAviso('');
    try {
      setConfig((await api.salvarFreteDaRede(config)).config);
      setAviso('Salvo. Vale para as entregas chamadas a partir de agora.');
    } catch (falha) {
      setAviso(falha instanceof Error ? falha.message : 'Não foi possível salvar.');
    }
  };
  const salvarCampanha = async (campanha: Record<string, unknown>) => {
    setAviso('');
    try {
      await api.salvarCampanhaDeFrete(campanha);
      setNova({ ...nova, nome: '' });
      carregar();
    } catch (falha) {
      setAviso(falha instanceof Error ? falha.message : 'Não foi possível salvar a campanha.');
    }
  };

  return (
    <section className="ctt frt" aria-label="Frete e repasse da rede">
      {margem && (
        <div className="frt-numeros">
          <article>
            <span>Entregas da rede (30 dias)</span>
            <strong>{margem.entregas}</strong>
          </article>
          <article>
            <span>Frete cobrado dos clientes</span>
            <strong>{reais(margem.freteCentavos)}</strong>
          </article>
          <article>
            <span>Repasse aos entregadores</span>
            <strong>{reais(margem.repasseCentavos)}</strong>
          </article>
          <article className={margem.margemCentavos < 0 ? 'is-negativa' : ''}>
            <span>Margem do frete</span>
            <strong>{reais(margem.margemCentavos)}</strong>
            {margem.negativas > 0 && <small>{margem.negativas} entregas com frete menor que o repasse</small>}
          </article>
        </div>
      )}

      <article className="frt-bloco">
        <h2>Repasse ao entregador</h2>
        <div className="frt-linha">
          <Dinheiro
            rotulo="Valor base"
            valor={config.repasseBaseCentavos}
            onChange={(v) => mudar({ repasseBaseCentavos: v })}
          />
          <label className="frt-campo">
            <span>Km incluídos na base</span>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              value={config.repasseKmIncluido}
              onChange={(evento) => mudar({ repasseKmIncluido: Number(evento.target.value) })}
            />
          </label>
          <Dinheiro
            rotulo="Por km a mais"
            valor={config.repassePorKmCentavos}
            onChange={(v) => mudar({ repassePorKmCentavos: v })}
          />
        </div>
        <p className="ctt-resumo">
          Exemplo: entrega de 5 km paga{' '}
          {reais(
            Math.ceil(
              (config.repasseBaseCentavos + Math.max(0, 5 - config.repasseKmIncluido) * config.repassePorKmCentavos) /
                50
            ) * 50
          )}{' '}
          ao entregador.
        </p>
        <div className="frt-linha">
          <label className="frt-chave">
            <input
              type="checkbox"
              checked={config.noite.ligado}
              onChange={(evento) => mudar({ noite: { ...config.noite, ligado: evento.target.checked } })}
            />
            Adicional da noite
          </label>
          <label className="frt-campo">
            <span>Das</span>
            <input
              type="time"
              value={config.noite.aPartirDe}
              onChange={(e) => mudar({ noite: { ...config.noite, aPartirDe: e.target.value } })}
            />
          </label>
          <label className="frt-campo">
            <span>Até</span>
            <input
              type="time"
              value={config.noite.ate}
              onChange={(e) => mudar({ noite: { ...config.noite, ate: e.target.value } })}
            />
          </label>
          <Dinheiro
            rotulo="Valor"
            valor={config.noite.centavos}
            onChange={(v) => mudar({ noite: { ...config.noite, centavos: v } })}
          />
        </div>
        <div className="frt-linha">
          <label className="frt-chave">
            <input
              type="checkbox"
              checked={config.chuva.ligado}
              onChange={(evento) => mudar({ chuva: { ...config.chuva, ligado: evento.target.checked } })}
            />
            Adicional de chuva (pelo tempo na loja)
          </label>
          <Dinheiro
            rotulo="Valor"
            valor={config.chuva.centavos}
            onChange={(v) => mudar({ chuva: { ...config.chuva, centavos: v } })}
          />
        </div>
        <div className="frt-linha">
          <label className="frt-chave">
            <input
              type="checkbox"
              checked={config.gorjeta.ligada}
              onChange={(evento) => mudar({ gorjeta: { ...config.gorjeta, ligada: evento.target.checked } })}
            />
            Gorjeta no checkout (100% do entregador)
          </label>
          {config.gorjeta.opcoesCentavos.map((valor, indice) => (
            <Dinheiro
              key={indice}
              rotulo={`Opção ${indice + 1}`}
              valor={valor}
              onChange={(v) => {
                const opcoes = [...config.gorjeta.opcoesCentavos];
                opcoes[indice] = v;
                mudar({ gorjeta: { ...config.gorjeta, opcoesCentavos: opcoes.filter((item) => item > 0) } });
              }}
            />
          ))}
        </div>
        <footer className="frt-rodape">
          {config.atualizadoEm && (
            <small>
              Última mudança: {new Date(config.atualizadoEm).toLocaleString('pt-BR')} · {config.por}
            </small>
          )}
          <button type="button" onClick={() => void salvar()}>
            Salvar
          </button>
        </footer>
      </article>

      <article className="frt-bloco">
        <h2>Campanhas de frete</h2>
        <p className="ctt-resumo">
          O frete de cada loja continua o das áreas de entrega dela. A campanha dá frete grátis ou desconto e diz quem
          paga a diferença. O repasse do entregador não muda.
        </p>
        <ul className="ctt-lista">
          {campanhas.map((campanha) => {
            const uso = margem?.campanhas.find((item) => item.id === campanha.id);
            return (
              <li key={campanha.id}>
                <header>
                  <strong>{campanha.nome}</strong>
                  <em className={`ctt-selo ${campanha.ativa ? 'is-ok' : 'is-neutro'}`}>
                    {campanha.ativa ? 'Ativa' : 'Encerrada'}
                  </em>
                  <time>
                    {campanha.de.split('-').reverse().join('/')} a {campanha.ate.split('-').reverse().join('/')}
                  </time>
                </header>
                <p className="ctt-dados">
                  <span>
                    {campanha.tipo === 'gratis'
                      ? 'Frete grátis'
                      : `Desconto de ${reais(campanha.descontoCentavos ?? 0)}`}{' '}
                    · paga: {QUEM[campanha.quemPaga]} ·{' '}
                    {campanha.lojas.length ? `${campanha.lojas.length} lojas` : 'todas as lojas'}
                  </span>
                  {uso && (
                    <span>
                      {uso.usos} pedidos · DDQ {reais(uso.ddqCentavos)} · lojas {reais(uso.lojaCentavos)}
                    </span>
                  )}
                </p>
                <footer>
                  <button type="button" onClick={() => void salvarCampanha({ ...campanha, ativa: !campanha.ativa })}>
                    {campanha.ativa ? 'Encerrar' : 'Reativar'}
                  </button>
                </footer>
              </li>
            );
          })}
        </ul>
        <div className="frt-linha">
          <label className="frt-campo">
            <span>Nome</span>
            <input
              value={nova.nome}
              onChange={(e) => setNova({ ...nova, nome: e.target.value })}
              placeholder="Ex.: Frete grátis de dezembro"
            />
          </label>
          <label className="frt-campo">
            <span>Tipo</span>
            <select
              value={nova.tipo}
              onChange={(e) => setNova({ ...nova, tipo: e.target.value as 'gratis' | 'desconto' })}
            >
              <option value="gratis">Frete grátis</option>
              <option value="desconto">Desconto no frete</option>
            </select>
          </label>
          {nova.tipo === 'desconto' && (
            <label className="frt-campo">
              <span>Desconto (R$)</span>
              <input
                inputMode="decimal"
                value={nova.desconto}
                onChange={(e) => setNova({ ...nova, desconto: e.target.value })}
              />
            </label>
          )}
          <label className="frt-campo">
            <span>Quem paga</span>
            <select value={nova.quemPaga} onChange={(e) => setNova({ ...nova, quemPaga: e.target.value as QuemPaga })}>
              {(Object.keys(QUEM) as QuemPaga[]).map((item) => (
                <option key={item} value={item}>
                  {QUEM[item]}
                </option>
              ))}
            </select>
          </label>
          <label className="frt-campo">
            <span>Início</span>
            <input type="date" value={nova.de} onChange={(e) => setNova({ ...nova, de: e.target.value })} />
          </label>
          <label className="frt-campo">
            <span>Fim</span>
            <input type="date" value={nova.ate} onChange={(e) => setNova({ ...nova, ate: e.target.value })} />
          </label>
        </div>
        <footer className="frt-rodape">
          <button
            type="button"
            onClick={() =>
              void salvarCampanha({
                nome: nova.nome,
                tipo: nova.tipo,
                descontoCentavos: nova.tipo === 'desconto' ? paraCentavos(nova.desconto) : undefined,
                quemPaga: nova.quemPaga,
                de: nova.de,
                ate: nova.ate,
                lojas: []
              })
            }
          >
            Criar campanha
          </button>
        </footer>
      </article>
      {aviso && (
        <p className="ctt-resumo" role="status">
          {aviso}
        </p>
      )}
    </section>
  );
}
