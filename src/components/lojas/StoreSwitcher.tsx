import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import { setActiveStore } from '../../services/session/store';

type StoreList = Awaited<ReturnType<typeof api.stores>>;

/**
 * Várias lojas na mesma conta: escolhe a loja aberta neste aparelho e cria outra (até o limite liberado pelo
 * administrador). Só aparece para o dono, e só quando a conta tem ou pode ter mais de uma loja.
 */
export function StoreSwitcher({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<StoreList | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .stores()
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (!data?.canSwitch || (data.stores.length < 2 && data.limit < 2)) return null;
  const active = data.stores.find((store) => store.id === data.activeId) ?? data.stores[0];

  const open = (id: string) => {
    const store = data.stores.find((item) => item.id === id);
    if (!store || store.id === active?.id) return;
    // A principal não precisa de cabeçalho; as outras ficam lembradas neste aparelho.
    setActiveStore(store.main ? '' : store.id);
    window.location.reload();
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const store = await api.createStore({ name, city });
      setActiveStore(store.id);
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível criar a loja.');
      setBusy(false);
    }
  };

  return (
    <div className={`store-switcher${compact ? ' is-compact' : ''}`}>
      <label>
        <span>Loja aberta neste aparelho</span>
        <select value={active?.id ?? ''} onChange={(event) => open(event.target.value)} aria-label="Trocar de loja">
          {data.stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
              {store.city ? ` · ${store.city}` : ''}
            </option>
          ))}
        </select>
      </label>
      {data.stores.length < data.limit &&
        (creating ? (
          <form onSubmit={create}>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Nome da nova loja"
              maxLength={80}
              required
              autoFocus
            />
            <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Cidade" maxLength={80} />
            <div>
              <button type="button" onClick={() => setCreating(false)} disabled={busy}>
                Cancelar
              </button>
              <button type="submit" className="is-primary" disabled={busy || name.trim().length < 2}>
                {busy ? 'Criando…' : 'Criar loja'}
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="store-switcher-add" onClick={() => setCreating(true)}>
            + Nova loja ({data.stores.length} de {data.limit})
          </button>
        ))}
      {error && (
        <small className="store-switcher-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
