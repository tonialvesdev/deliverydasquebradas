import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';

type Collection = { name: string; records: number; size: number; hidden: boolean };
type Page = { collection: string; total: number; page: number; pages: number; records: unknown[] };

const tamanho = (characters: number) =>
  characters > 1_000_000
    ? `${(characters / 1_000_000).toFixed(1)} MB`
    : characters > 1000
      ? `${Math.round(characters / 1000)} KB`
      : `${characters} B`;

/**
 * Consulta ao banco (dev backend e administrador): só leitura. Os dados pessoais chegam mascarados do servidor
 * e cada consulta fica registrada com quem fez.
 */
export function BancoDeDadosPanel() {
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [typed, setTyped] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [erro, setErro] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api
      .databaseCollections()
      .then((result) => setCollections(result.collections))
      .catch((reason) => setErro(reason instanceof Error ? reason.message : 'Não foi possível abrir o banco.'));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setLoading(true);
    setErro('');
    api
      .databaseRecords(selected, pageNumber, query)
      .then(setPage)
      .catch((reason) => {
        setPage(null);
        setErro(reason instanceof Error ? reason.message : 'Não foi possível ler a coleção.');
      })
      .finally(() => setLoading(false));
  }, [selected, pageNumber, query]);

  const abrir = (name: string) => {
    setSelected(name);
    setPageNumber(1);
    setQuery('');
    setTyped('');
  };

  return (
    <div className="admin-banco">
      <p className="admin-hint">
        Só leitura: nada pode ser alterado por aqui. Senhas e chaves nunca aparecem; e-mail, telefone, documentos,
        endereço, nomes de clientes e o texto das conversas aparecem escondidos. Cada consulta fica registrada.
      </p>
      {erro && (
        <p className="admin-error" role="alert">
          {erro}
        </p>
      )}
      <div className="admin-banco-grade">
        <nav className="admin-banco-colecoes" aria-label="Coleções">
          {!collections && !erro && <p className="admin-empty ui-loading">Carregando…</p>}
          {collections?.map((item) => (
            <button
              type="button"
              key={item.name}
              aria-pressed={selected === item.name}
              disabled={item.hidden}
              title={item.hidden ? 'Só dados de acesso: os registros não aparecem' : undefined}
              onClick={() => abrir(item.name)}
            >
              <span>{item.name}</span>
              <small>
                {item.records} · {tamanho(item.size)}
                {item.hidden ? ' · protegida' : ''}
              </small>
            </button>
          ))}
        </nav>
        <section className="admin-banco-registros" aria-live="polite">
          {!selected ? (
            <p className="admin-empty">Escolha uma coleção para ver os registros (do mais novo para o mais antigo).</p>
          ) : (
            <>
              <form
                className="admin-toolbar"
                onSubmit={(event) => {
                  event.preventDefault();
                  setPageNumber(1);
                  setQuery(typed);
                }}
              >
                <input
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  placeholder={`Buscar em ${selected}`}
                  aria-label="Buscar na coleção"
                />
                <button type="submit">Buscar</button>
                {page && (
                  <span>
                    {page.total} registros · página {page.page} de {page.pages}
                  </span>
                )}
              </form>
              {loading && <p className="admin-empty ui-loading">Carregando…</p>}
              {page && !loading && (
                <>
                  {page.records.map((record, index) => (
                    <pre key={index} className="admin-banco-registro">
                      {JSON.stringify(record, null, 2)}
                    </pre>
                  ))}
                  {!page.records.length && <p className="admin-empty">Nenhum registro.</p>}
                  <div className="admin-banco-paginas">
                    <button type="button" disabled={page.page <= 1} onClick={() => setPageNumber(page.page - 1)}>
                      ‹ Anterior
                    </button>
                    <button
                      type="button"
                      disabled={page.page >= page.pages}
                      onClick={() => setPageNumber(page.page + 1)}
                    >
                      Próxima ›
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
