import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SEGMENTS, type Segment } from '../../utils/modelosCardapio';

type Props = {
  onAdd: (segments: Segment[]) => void | Promise<void>;
  /** Produtos sem foto com o mesmo nome de um exemplo: quantos são e como preencher. */
  photoCandidates?: number;
  onFillPhotos?: () => void | Promise<void>;
  onClose: () => void;
};

/** Escolhe os tipos de loja cujos exemplos entram no cardápio (categorias, produtos e listas da biblioteca). */
export function MenuExamplesDialog({ onAdd, photoCandidates = 0, onFillPhotos, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<Segment[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (chosen.length) void onAdd(chosen);
  };

  return (
    <dialog ref={dialogRef} className="menu-dialog" aria-labelledby="menu-examples-title" onClose={onClose}>
      <form onSubmit={submit}>
        <header>
          <h2 id="menu-examples-title">Exemplos de cardápio</h2>
          <button type="button" aria-label="Fechar" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="menu-dialog-body">
          <p className="menu-library-intro">
            Escolha os tipos de loja. Entram categorias, produtos com complementos montados e as listas da biblioteca
            (sabores, bordas, complementos). Depois é só trocar nomes, preços e fotos, ou excluir o que não usar.
          </p>
          {photoCandidates > 0 && onFillPhotos && (
            <div className="menu-examples-photos">
              <span>
                {photoCandidates === 1
                  ? '1 produto seu está sem foto e tem o mesmo nome de um exemplo.'
                  : `${photoCandidates} produtos seus estão sem foto e têm o mesmo nome de um exemplo.`}
              </span>
              <button type="button" onClick={() => void onFillPhotos()}>
                Colocar fotos de exemplo nos produtos sem foto
              </button>
            </div>
          )}
          <fieldset className="menu-examples">
            <legend>Tipos de loja</legend>
            {SEGMENTS.map((segment) => (
              <label key={segment.id} className={chosen.includes(segment.id) ? 'active' : ''}>
                <input
                  type="checkbox"
                  checked={chosen.includes(segment.id)}
                  onChange={(event) =>
                    setChosen((current) =>
                      event.target.checked ? [...current, segment.id] : current.filter((id) => id !== segment.id)
                    )
                  }
                />
                <span>
                  <strong>{segment.label}</strong>
                  <small>{segment.summary}</small>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        <footer>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="is-primary" disabled={!chosen.length}>
            Adicionar ao cardápio
          </button>
        </footer>
      </form>
    </dialog>
  );
}
