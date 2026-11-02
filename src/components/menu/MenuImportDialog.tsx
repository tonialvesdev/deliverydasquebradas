import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../services/api/client';
import type { MenuCatalogProduct } from '../../services/menuCatalog';
import { fitImage } from '../../utils/image';
import { duplicateKeys, mergeImported, toPrice, type ImportedProduct } from '../../utils/importarCardapio';
import { groupRule, hasRequiredChoice, startingPrice } from '../../utils/productOptions';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `product-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const MAX_FILES = 6;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Item da prévia: o que a IA leu, mais o que o lojista marcou e corrigiu na tela. */
type Row = ImportedProduct & { key: string; selected: boolean; priceText: string; dropGroups: boolean };

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Não foi possível abrir "${file.name}".`));
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.readAsDataURL(file);
  });

/** Problema que impede de importar a linha, em palavras (vazio quando está tudo certo). */
function rowIssue(row: Row) {
  if (!row.name.trim()) return 'Informe o nome.';
  if (!row.category.trim()) return 'Informe a categoria.';
  const price = toPrice(row.priceText);
  const fromChoice = !row.dropGroups && hasRequiredChoice(row);
  if (price === null && !(fromChoice && !row.priceText.trim())) return 'Preço inválido.';
  if (!price && !fromChoice) return 'Informe o preço.';
  return '';
}

type Props = {
  /** Cardápio atual: a importação soma a ele, sem apagar nada. */
  products: MenuCatalogProduct[];
  onClose: () => void;
  onImport: (next: MenuCatalogProduct[], message: string) => void;
};

/**
 * Importar cardápio com IA: o lojista envia fotos/PDF do cardápio impresso ou cola o texto, confere a
 * prévia (marca, corrige nome, categoria e preço) e importa. O servidor só lê; quem grava é o gestor,
 * pelo mesmo caminho de sempre.
 */
export function MenuImportDialog({ products, onClose, onImport }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ configured: boolean; dailyLimit: number; remainingToday: number } | null>(
    null
  );
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [discarded, setDiscarded] = useState<{ name: string; reason: string }[]>([]);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !reading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, reading]);

  useEffect(() => {
    let active = true;
    api
      .menuImportStatus()
      .then((value) => {
        if (active) setStatus(value);
      })
      .catch(() => {
        /* o erro aparece ao tentar importar */
      });
    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          [...products.map((product) => product.category), ...(rows ?? []).map((row) => row.category)].filter(Boolean)
        )
      ),
    [products, rows]
  );
  const duplicates = useMemo(() => duplicateKeys(products, rows ?? []), [products, rows]);
  const chosen = (rows ?? []).filter((row) => row.selected && !duplicates.has(row.key));
  const blocked = chosen.filter((row) => rowIssue(row)).length;
  const unavailable = status ? !status.configured : false;
  const noQuota = status ? status.configured && status.remainingToday < 1 : false;

  const addFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = '';
    const invalid = picked.find((file) => !(file.type.startsWith('image/') || file.type === 'application/pdf'));
    if (invalid) return setError(`"${invalid.name}" não é uma foto nem um PDF.`);
    const pdfTooBig = picked.find((file) => file.type === 'application/pdf' && file.size > MAX_FILE_BYTES);
    if (pdfTooBig) return setError(`"${pdfTooBig.name}" passa de 5 MB. Divida o PDF em partes menores.`);
    if (files.length + picked.length > MAX_FILES) return setError(`Envie até ${MAX_FILES} arquivos por vez.`);
    setError('');
    setFiles((current) => [...current, ...picked]);
  };

  const read = async () => {
    if (!files.length && text.trim().length < 10)
      return setError('Envie a foto ou o PDF do cardápio, ou cole o texto dele.');
    setReading(true);
    setError('');
    try {
      // Fotos de celular são reduzidas aqui (o texto continua legível); PDFs vão como estão.
      const payload = await Promise.all(
        files.map(async (file) =>
          file.type === 'application/pdf'
            ? { name: file.name, mediaType: 'application/pdf', data: await readBase64(file) }
            : { name: file.name, mediaType: 'image/jpeg', data: (await fitImage(file)).replace(/^data:[^,]*,/, '') }
        )
      );
      const result = await api.importMenuWithAi({ files: payload, text: text.trim() || undefined });
      setRows(
        result.products.map((product, index) => ({
          ...product,
          key: String(index),
          selected: true,
          priceText: product.price ? product.price.toFixed(2).replace('.', ',') : '',
          dropGroups: false
        }))
      );
      setNotes(result.notes);
      setDiscarded(result.discarded);
      setStatus((current) => current && { ...current, remainingToday: Math.max(0, current.remainingToday - 1) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível ler o cardápio.');
    } finally {
      setReading(false);
    }
  };

  const change = (key: string, changes: Partial<Row>) =>
    setRows((current) => current && current.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  const selectable = (rows ?? []).filter((row) => !duplicates.has(row.key));

  const confirm = () => {
    if (!chosen.length || blocked) return;
    const incoming: ImportedProduct[] = chosen.map((row) => ({
      name: row.name,
      description: row.description,
      category: row.category,
      price: toPrice(row.priceText) ?? 0,
      ...(!row.dropGroups && row.optionGroups?.length ? { optionGroups: row.optionGroups } : {})
    }));
    const merged = mergeImported(products, incoming, newId);
    const extra = [
      merged.skipped.length ? `${merged.skipped.length} já existiam e foram mantidos` : '',
      merged.overflow ? `${merged.overflow} não couberam (limite de 250 produtos)` : ''
    ]
      .filter(Boolean)
      .join('; ');
    onImport(
      merged.products,
      `${merged.added} ${merged.added === 1 ? 'item importado' : 'itens importados'} com a IA${extra ? `; ${extra}` : ''}. Revise preços e fotos no gestor.`
    );
  };

  // Fora da tela do gestor: os módulos do painel têm animação de entrada, e um filho dela não cobriria a janela toda.
  return createPortal(
    <div
      className="menu-import-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!reading) onClose();
      }}
    >
      <div
        className="menu-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="menu-import-title"
        tabIndex={-1}
        ref={dialogRef}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span>Com inteligência artificial</span>
            <h2 id="menu-import-title">Importar cardápio</h2>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} disabled={reading}>
            ×
          </button>
        </header>

        {!rows ? (
          <div className="menu-import-body">
            <p className="menu-import-lead">
              Envie a foto ou o PDF do cardápio impresso, ou cole o texto. A IA separa categorias, produtos, preços e
              tamanhos; você confere tudo antes de importar. O que já está no cardápio não é apagado.
            </p>
            {unavailable && (
              <p className="menu-import-alert" role="alert">
                A importação com IA ainda não foi ativada neste servidor (falta a chave ANTHROPIC_API_KEY). Fale com o
                suporte, ou cadastre os produtos manualmente.
              </p>
            )}
            {noQuota && (
              <p className="menu-import-alert" role="alert">
                Você já usou as {status!.dailyLimit} importações de hoje. Amanhã dá para importar de novo.
              </p>
            )}
            <div className="menu-import-drop">
              <input ref={fileInput} type="file" accept="image/*,application/pdf" multiple hidden onChange={addFiles} />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={reading || files.length >= MAX_FILES}
              >
                Escolher fotos ou PDF
              </button>
              <small>Até {MAX_FILES} arquivos · fotos são reduzidas automaticamente · PDF até 5 MB</small>
              {files.length > 0 && (
                <ul>
                  {files.map((file, index) => (
                    <li key={`${file.name}-${index}`}>
                      <span>{file.name}</span>
                      <button
                        type="button"
                        aria-label={`Remover ${file.name}`}
                        onClick={() => setFiles((current) => current.filter((_, position) => position !== index))}
                        disabled={reading}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <label className="menu-import-text">
              <span>Ou cole o texto do cardápio</span>
              <textarea
                value={text}
                rows={6}
                maxLength={30000}
                onChange={(event) => setText(event.target.value)}
                placeholder={'Pizzas\nCalabresa - R$ 42,00\nPortuguesa - R$ 46,00\n\nBebidas\nCoca-Cola 2L - R$ 12,00'}
                disabled={reading}
              />
            </label>
            {error && (
              <p className="menu-import-alert" role="alert">
                {error}
              </p>
            )}
            <footer>
              <button type="button" className="menu-import-secondary" onClick={onClose} disabled={reading}>
                Cancelar
              </button>
              <button
                type="button"
                className="menu-import-primary"
                onClick={() => void read()}
                disabled={reading || unavailable || noQuota}
              >
                {reading ? 'Lendo o cardápio…' : 'Ler cardápio com a IA'}
              </button>
            </footer>
            {reading && (
              <p className="menu-import-wait" role="status">
                A IA está lendo o cardápio. Isso leva de 10 segundos a 1 minuto.
              </p>
            )}
          </div>
        ) : (
          <div className="menu-import-body">
            <p className="menu-import-lead">
              <b>
                {rows.length} {rows.length === 1 ? 'item encontrado' : 'itens encontrados'}.
              </b>{' '}
              Desmarque o que não quiser e corrija nome, categoria ou preço. Itens que já existem no cardápio (mesmo
              nome) ficam de fora.
            </p>
            {notes.length > 0 && (
              <ul className="menu-import-notes">
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
            {discarded.length > 0 && (
              <details className="menu-import-notes">
                <summary>
                  {discarded.length} {discarded.length === 1 ? 'item descartado' : 'itens descartados'} pela validação
                </summary>
                <ul>
                  {discarded.map((item, index) => (
                    <li key={`${item.name}-${index}`}>
                      <b>{item.name}</b>: {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <div className="menu-import-toolbar">
              <button
                type="button"
                onClick={() => setRows((current) => current && current.map((row) => ({ ...row, selected: true })))}
              >
                Marcar todos
              </button>
              <button
                type="button"
                onClick={() => setRows((current) => current && current.map((row) => ({ ...row, selected: false })))}
              >
                Desmarcar todos
              </button>
              <span>
                {chosen.length} de {selectable.length} marcados
              </span>
            </div>
            <datalist id="menu-import-categories">
              {categories.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
            <ul className="menu-import-rows">
              {rows.map((row) => {
                const duplicate = duplicates.has(row.key);
                const issue = row.selected && !duplicate ? rowIssue(row) : '';
                const groups = row.dropGroups ? undefined : row.optionGroups;
                return (
                  <li key={row.key} className={`${duplicate ? 'is-duplicate' : ''}${issue ? ' has-issue' : ''}`}>
                    <input
                      type="checkbox"
                      checked={row.selected && !duplicate}
                      disabled={duplicate}
                      onChange={(event) => change(row.key, { selected: event.target.checked })}
                      aria-label={`Importar ${row.name}`}
                    />
                    <div className="menu-import-fields">
                      <input
                        value={row.name}
                        onChange={(event) => change(row.key, { name: event.target.value })}
                        aria-label="Nome"
                        maxLength={100}
                      />
                      <input
                        value={row.category}
                        onChange={(event) => change(row.key, { category: event.target.value })}
                        list="menu-import-categories"
                        aria-label="Categoria"
                        maxLength={80}
                      />
                      <input
                        value={row.priceText}
                        onChange={(event) => change(row.key, { priceText: event.target.value })}
                        inputMode="decimal"
                        aria-label={groups?.some((group) => group.min >= 1) ? 'Preço base (R$)' : 'Preço (R$)'}
                        placeholder={groups?.some((group) => group.min >= 1) ? 'base 0,00' : '0,00'}
                      />
                      {row.description && <p>{row.description}</p>}
                      {groups?.map((group) => (
                        <small key={group.id} className="menu-import-group">
                          <b>{group.name}</b> ({groupRule(group).toLowerCase()}):{' '}
                          {group.options
                            .map((option) => `${option.name}${option.price ? ` ${money(option.price)}` : ''}`)
                            .join(' · ')}
                        </small>
                      ))}
                      {groups?.length ? (
                        <small className="menu-import-from">
                          a partir de{' '}
                          {money(startingPrice({ price: toPrice(row.priceText) ?? 0, optionGroups: groups }))}
                        </small>
                      ) : null}
                      {row.optionGroups?.length ? (
                        <button
                          type="button"
                          className="menu-import-link"
                          onClick={() => change(row.key, { dropGroups: !row.dropGroups })}
                        >
                          {row.dropGroups ? 'Voltar a usar os complementos' : 'Importar sem complementos'}
                        </button>
                      ) : null}
                      {duplicate && (
                        <em>
                          Já existe no cardápio: será mantido o que está lá. Mude o nome para importar mesmo assim.
                        </em>
                      )}
                      {issue && <em role="alert">{issue}</em>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <footer>
              <button
                type="button"
                className="menu-import-secondary"
                onClick={() => {
                  setRows(null);
                  setError('');
                }}
              >
                Voltar
              </button>
              <button
                type="button"
                className="menu-import-primary"
                onClick={confirm}
                disabled={!chosen.length || blocked > 0}
              >
                {blocked
                  ? `Corrija ${blocked} ${blocked === 1 ? 'item' : 'itens'}`
                  : `Importar ${chosen.length} ${chosen.length === 1 ? 'item' : 'itens'}`}
              </button>
            </footer>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
