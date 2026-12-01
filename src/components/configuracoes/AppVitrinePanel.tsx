import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { categoryFromSegment, MARKETPLACE_CATEGORIES, type MarketplaceCategoryId } from '../../utils/marketplace';
import './app-vitrine.css';

/**
 * "Aparecer no app Delivery das Quebradas": a loja escolhe se entra na vitrine (padrão: sim) e em qual categoria.
 * Fica no topo de Configurações → Seu cardápio digital.
 */
export function AppVitrinePanel() {
  const [estado, setEstado] = useState<{ listed: boolean; category: MarketplaceCategoryId | null; segment: string } | null>(
    null
  );
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    api
      .marketplaceMyStore()
      .then((resposta) => setEstado(resposta))
      .catch(() => setEstado(null));
  }, []);

  if (!estado) return null;
  const categoria = estado.category ?? categoryFromSegment(estado.segment);

  const salvar = async (mudanca: Partial<{ listed: boolean; category: MarketplaceCategoryId }>) => {
    const proximo = { listed: estado.listed, category: categoria, ...mudanca };
    setSalvando(true);
    setAviso('');
    try {
      const salvo = await api.saveMarketplaceMyStore(proximo);
      setEstado({ ...estado, ...salvo });
      setAviso(salvo.listed ? 'Salvo. A vitrine do app se atualiza em até 1 minuto.' : 'Sua loja saiu do app.');
    } catch (reason) {
      setAviso(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="app-vitrine" aria-labelledby="app-vitrine-titulo">
      <div className="app-vitrine-topo">
        <div>
          <h2 id="app-vitrine-titulo">App Delivery das Quebradas</h2>
          <p>
            Sua loja aparece na vitrine do app, junto com as outras lojas da quebrada. O cliente abre o seu cardápio por
            lá e o pedido chega aqui como sempre.
          </p>
        </div>
        <label className="app-vitrine-chave">
          <input
            type="checkbox"
            checked={estado.listed}
            disabled={salvando}
            onChange={(event) => void salvar({ listed: event.target.checked })}
          />
          <span>{estado.listed ? 'Aparecendo no app' : 'Fora do app'}</span>
        </label>
      </div>
      {estado.listed && (
        <label className="app-vitrine-categoria">
          Categoria no app
          <select
            value={categoria}
            disabled={salvando}
            onChange={(event) => void salvar({ category: event.target.value as MarketplaceCategoryId })}
          >
            {MARKETPLACE_CATEGORIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.emoji} {item.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {aviso && (
        <p className="app-vitrine-aviso" role="status">
          {aviso}
        </p>
      )}
    </section>
  );
}
