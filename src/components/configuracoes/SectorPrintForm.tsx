import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { MAX_SECTORS, type PrintSector } from '../../utils/setoresImpressao';

/**
 * Comanda por setor (alternativa à comanda única, que continua sendo o padrão). A loja cria os setores
 * (Cozinha, Bar…) e escolhe as categorias de cada um; cada setor recebe uma via só com os itens dele.
 */
export function SectorPrintForm() {
  const [mode, setMode] = useState<'single' | 'sectors'>('single');
  const [sectors, setSectors] = useState<PrintSector[]>([]);
  const [fullCopy, setFullCopy] = useState(true);
  const [categories, setCategories] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void Promise.all([api.printSettings(), api.storefrontAdmin()])
      .then(([print, admin]) => {
        setMode(print.mode ?? 'single');
        setSectors(print.sectors ?? []);
        setFullCopy(print.fullCopy ?? true);
        const names = [
          ...admin.categories.map((category) => category.name),
          ...admin.products.map((product) => product.category)
        ].filter(Boolean);
        setCategories([...new Set(names)]);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  if (!loaded) return null;

  const change = (index: number, next: Partial<PrintSector>) => {
    setSectors((current) => current.map((sector, at) => (at === index ? { ...sector, ...next } : sector)));
    setMessage('');
  };
  const toggleCategory = (index: number, category: string, on: boolean) => {
    // Uma categoria fica em um setor só: marcar aqui tira dos outros.
    setSectors((current) =>
      current.map((sector, at) => ({
        ...sector,
        categories:
          at === index
            ? on
              ? [...sector.categories, category]
              : sector.categories.filter((item) => item !== category)
            : on
              ? sector.categories.filter((item) => item !== category)
              : sector.categories
      }))
    );
    setMessage('');
  };
  const add = () => {
    const name = sectors.length === 0 ? 'Cozinha' : sectors.length === 1 ? 'Bar' : `Setor ${sectors.length + 1}`;
    setSectors((current) => [...current, { id: '', name, categories: [] }]);
    setMessage('');
  };

  const save = async (nextMode = mode) => {
    if (nextMode === 'sectors' && !sectors.some((sector) => sector.name.trim()))
      return setMessage('Crie pelo menos um setor com nome.');
    setSaving(true);
    try {
      const current = await api.printSettings();
      const saved = await api.savePrintSettings({ ...current, mode: nextMode, sectors, fullCopy });
      setMode(saved.mode ?? 'single');
      setSectors(saved.sectors ?? []);
      setMessage(
        saved.mode === 'sectors'
          ? 'Comanda por setor ligada. Cada setor recebe só os itens dele.'
          : 'Comanda única (normal) ligada.'
      );
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="store-tool-form sector-print">
      <h2>Comanda por setor (opcional)</h2>
      <p className="store-tool-hint">
        O normal é sair uma comanda com o pedido inteiro. Se a loja tem cozinha e bar separados, ligue a comanda por
        setor: cada setor recebe uma via só com os itens das categorias dele. Item de categoria sem setor vai para o
        primeiro setor.
      </p>
      <div className="store-tool-checks">
        <label>
          <input
            type="radio"
            name="print-mode"
            checked={mode === 'single'}
            onChange={() => {
              setMode('single');
              void save('single');
            }}
          />{' '}
          Comanda única (normal)
        </label>
        <label>
          <input
            type="radio"
            name="print-mode"
            checked={mode === 'sectors'}
            onChange={() => {
              setMode('sectors');
              if (!sectors.length) add();
            }}
          />{' '}
          Uma comanda por setor
        </label>
      </div>
      {mode === 'sectors' && (
        <>
          {sectors.map((sector, index) => (
            <fieldset key={index} className="sector-print-item">
              <div className="sector-print-head">
                <input
                  value={sector.name}
                  onChange={(event) => change(index, { name: event.target.value })}
                  maxLength={30}
                  aria-label="Nome do setor"
                  placeholder="Ex.: Cozinha"
                />
                <button
                  type="button"
                  onClick={() => setSectors((current) => current.filter((_, at) => at !== index))}
                  aria-label={`Remover o setor ${sector.name}`}
                >
                  Remover
                </button>
              </div>
              {categories.length ? (
                <div className="sector-print-categories">
                  {categories.map((category) => (
                    <label key={category}>
                      <input
                        type="checkbox"
                        checked={sector.categories.includes(category)}
                        onChange={(event) => toggleCategory(index, category, event.target.checked)}
                      />{' '}
                      {category}
                    </label>
                  ))}
                </div>
              ) : (
                <small>Cadastre categorias no cardápio para separar por setor.</small>
              )}
            </fieldset>
          ))}
          {sectors.length < MAX_SECTORS && (
            <button type="button" onClick={add}>
              + Adicionar setor
            </button>
          )}
          <label className="printer-check">
            <input type="checkbox" checked={fullCopy} onChange={(event) => setFullCopy(event.target.checked)} />
            <span>
              <strong>Imprimir também a comanda completa</strong>
              <small>Com o pedido inteiro, os valores e a cobrança: para o caixa ou para o entregador.</small>
            </span>
          </label>
          <div className="store-tool-actions">
            <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Salvando…' : 'Salvar setores'}
            </button>
          </div>
        </>
      )}
      {message && (
        <p className="store-tool-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
