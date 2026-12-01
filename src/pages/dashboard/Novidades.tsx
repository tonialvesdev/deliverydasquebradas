import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NOVIDADES, novidadesPara, novidadesPendentes, type Novidade } from '../../config/novidades';

const keyOf = (userId: string) => `deliverydq:novidades-vistas:${userId}`;
function lastSeen(userId: string) {
  try {
    return window.localStorage.getItem(keyOf(userId));
  } catch {
    return null;
  }
}
function markSeen(userId: string) {
  try {
    if (NOVIDADES[0]) window.localStorage.setItem(keyOf(userId), NOVIDADES[0].id);
  } catch {
    // sem armazenamento: aparece de novo na próxima vez
  }
}

const formatDay = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Janela de Novidades: abre sozinha depois de uma atualização (uma vez) e pelo botão "Novidades" do Início.
 * `open` controlado de fora para o botão; sem ele, só o aviso automático.
 */
export function Novidades({
  userId,
  accountCreatedAt,
  isAdmin = false,
  open,
  onClose
}: {
  userId: string;
  accountCreatedAt: string;
  /** Administrador do sistema: vê também as novidades do painel de administração. */
  isAdmin?: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const visiveis = novidadesPara(isAdmin);
  const [pending, setPending] = useState<Novidade[]>(() =>
    novidadesPendentes(lastSeen(userId), accountCreatedAt, visiveis)
  );
  // Conta nova: o histórico conta como visto, para não aparecer depois.
  useEffect(() => {
    if (!lastSeen(userId) && !pending.length) markSeen(userId);
  }, [userId, pending.length]);

  const close = () => {
    markSeen(userId);
    setPending([]);
    onClose();
  };
  const notes = open ? visiveis.slice(0, 5) : pending;
  if (!notes.length) return null;

  // Direto no <body>: dentro do painel, um elemento pai com transform tiraria a janela do centro da tela.
  return createPortal(
    <div className="novidades-backdrop" role="presentation" onMouseDown={close}>
      <section
        className="novidades-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="novidades-titulo"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <small>Novidades do Delivery das Quebradas</small>
          <h2 id="novidades-titulo">{open ? 'O que mudou no sistema' : 'O sistema foi atualizado'}</h2>
        </header>
        <div className="novidades-lista">
          {notes.map((note) => (
            <article key={note.id}>
              <h3>
                {note.title}
                <time dateTime={note.date}>{formatDay(note.date)}</time>
              </h3>
              <ul>
                {note.items.map((item) => (
                  <li key={item.title}>
                    <b>{item.title}</b>
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <footer>
          <button type="button" className="button" onClick={close} autoFocus>
            Entendi
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
