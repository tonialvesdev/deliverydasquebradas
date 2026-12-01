import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { MarketplaceBanner, MarketplaceConfig } from '../../utils/marketplace';
import './marketplace-admin.css';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const lista = (texto: string) =>
  texto
    .split(/[\s,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

type Relatorio = Awaited<ReturnType<typeof api.marketplaceReport>>;

/**
 * App Delivery das Quebradas no painel de administração: comissão, lojas em destaque ("Famosos na quebrada"),
 * lojas escondidas da vitrine, banners do topo e o relatório dos pedidos que vieram pelo app.
 */
export function MarketplaceAdminPanel() {
  const [config, setConfig] = useState<MarketplaceConfig | null>(null);
  const [destaques, setDestaques] = useState('');
  const [escondidas, setEscondidas] = useState('');
  const [banners, setBanners] = useState<MarketplaceBanner[]>([]);
  const [comissao, setComissao] = useState('12');
  const [dias, setDias] = useState(30);
  const [relatorio, setRelatorio] = useState<Relatorio | null>(null);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    api
      .marketplaceAdmin()
      .then((atual) => {
        setConfig(atual);
        setDestaques(atual.featured.join(', '));
        setEscondidas(atual.hidden.join(', '));
        setBanners(atual.banners);
        setComissao(String(atual.commissionPercent).replace('.', ','));
      })
      .catch((reason) => setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  useEffect(() => {
    setRelatorio(null);
    api
      .marketplaceReport(dias)
      .then(setRelatorio)
      .catch((reason) => setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar o relatório.'));
  }, [dias]);

  const salvar = async () => {
    setSalvando(true);
    setAviso('');
    setErro('');
    try {
      const salvo = await api.saveMarketplaceAdmin({
        commissionPercent: Number(comissao.replace(',', '.')) || 0,
        featured: lista(destaques),
        hidden: lista(escondidas),
        banners
      });
      setConfig(salvo);
      setBanners(salvo.banners);
      setAviso('Salvo. O app mostra as mudanças em até 30 segundos.');
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const mudarBanner = (indice: number, mudanca: Partial<MarketplaceBanner>) =>
    setBanners((atuais) => atuais.map((banner, k) => (k === indice ? { ...banner, ...mudanca } : banner)));

  return (
    <section className="admin-mk" aria-label="App Delivery das Quebradas">
      {erro && <p className="admin-error">{erro}</p>}

      <div className="admin-mk-bloco">
        <div className="admin-toolbar">
          <label>
            Período{' '}
            <select value={dias} onChange={(event) => setDias(Number(event.target.value))}>
              <option value={7}>7 dias</option>
              <option value={30}>30 dias</option>
              <option value={90}>90 dias</option>
              <option value={365}>12 meses</option>
            </select>
          </label>
          {relatorio && (
            <p>
              <strong>{relatorio.orders}</strong> pedido(s) pelo app · vendas {brl(relatorio.sales)} · comissão (
              {relatorio.commissionPercent.toLocaleString('pt-BR')}%) <strong>{brl(relatorio.commission)}</strong>
            </p>
          )}
        </div>
        {relatorio && relatorio.stores.length > 0 ? (
          <div className="admin-ai-costs-scroll">
            <table>
              <thead>
                <tr>
                  <th>Loja</th>
                  <th>Pedidos</th>
                  <th>Vendas</th>
                  <th>Comissão</th>
                </tr>
              </thead>
              <tbody>
                {relatorio.stores.map((loja) => (
                  <tr key={loja.businessId}>
                    <td>
                      <strong>{loja.name}</strong>
                    </td>
                    <td>{loja.orders}</td>
                    <td>{brl(loja.sales)}</td>
                    <td>{brl(loja.commission)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          relatorio && <p className="admin-empty">Nenhum pedido pelo app neste período.</p>
        )}
        <p className="admin-ai-costs-note">
          A comissão é calculada sobre os produtos (sem a taxa de entrega e já com os descontos), só nos pedidos feitos
          pela vitrine do app e não cancelados. O repasse é combinado com cada loja.
        </p>
      </div>

      {config && (
        <div className="admin-mk-bloco admin-mk-form">
          <h2>Ajustes do app</h2>
          <label>
            Comissão do app (%)
            <input inputMode="decimal" value={comissao} onChange={(event) => setComissao(event.target.value)} />
          </label>
          <label>
            Famosos na quebrada (endereços das lojas, separados por vírgula)
            <input
              value={destaques}
              onChange={(event) => setDestaques(event.target.value)}
              placeholder="ex.: burguer-do-ze, acai-da-vila"
            />
            <small>O endereço é o final do link do cardápio: /pedido/endereco-da-loja.</small>
          </label>
          <label>
            Lojas escondidas do app
            <input value={escondidas} onChange={(event) => setEscondidas(event.target.value)} />
          </label>

          <fieldset>
            <legend>Banners do topo (até 6)</legend>
            {banners.map((banner, indice) => (
              <div key={banner.id} className="admin-mk-banner">
                <input
                  value={banner.title}
                  maxLength={60}
                  placeholder="Título"
                  onChange={(event) => mudarBanner(indice, { title: event.target.value })}
                />
                <input
                  value={banner.text}
                  maxLength={120}
                  placeholder="Texto"
                  onChange={(event) => mudarBanner(indice, { text: event.target.value })}
                />
                <input
                  value={banner.slug ?? ''}
                  placeholder="Loja (opcional)"
                  onChange={(event) => mudarBanner(indice, { slug: event.target.value || undefined })}
                />
                <select
                  value={banner.tone}
                  onChange={(event) => mudarBanner(indice, { tone: event.target.value as MarketplaceBanner['tone'] })}
                >
                  <option value="amarelo">Amarelo</option>
                  <option value="vermelho">Vermelho</option>
                  <option value="preto">Preto</option>
                </select>
                <button
                  type="button"
                  aria-label="Tirar banner"
                  onClick={() => setBanners((atuais) => atuais.filter((_, k) => k !== indice))}
                >
                  ✕
                </button>
              </div>
            ))}
            {banners.length < 6 && (
              <button
                type="button"
                className="admin-mk-add"
                onClick={() =>
                  setBanners((atuais) => [
                    ...atuais,
                    { id: `banner-${Date.now()}`, title: '', text: '', tone: 'amarelo' }
                  ])
                }
              >
                + Banner
              </button>
            )}
          </fieldset>

          <div className="admin-mk-acoes">
            <button type="button" className="button primary" disabled={salvando} onClick={() => void salvar()}>
              {salvando ? 'Salvando…' : 'Salvar ajustes do app'}
            </button>
            {aviso && <span role="status">{aviso}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
