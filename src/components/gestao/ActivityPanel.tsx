import { useEffect, useState, type CSSProperties } from 'react';
import { api, type ActivityList } from '../../services/api/client';
import { ROLE_INFO, type TeamRole } from '../../config/equipe';
import { ACTIVITY_ACTIONS, ACTIVITY_CATEGORIES, ACTIVITY_RETENTION_DAYS } from '../../utils/atividades';
import { LoadingRows } from '../ui';

const dayOf = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(date);
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

/** Registro de atividades: quem fez o quê nas ações sensíveis (só quem gerencia a equipe). */
export function ActivityPanel({ onBack }: { onBack: () => void }) {
  const today = dayOf(new Date());
  const [filter, setFilter] = useState({
    from: dayOf(new Date(Date.now() - 6 * 86_400_000)),
    to: today,
    user: '',
    category: ''
  });
  const [list, setList] = useState<ActivityList | null>(null);
  const [people, setPeople] = useState<ActivityList['people']>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setList(null);
    setError('');
    api
      .activity(filter)
      .then((result) => {
        if (!active) return;
        setList(result);
        // A lista de pessoas vem do que foi registrado: guarda a maior vista para o filtro não encolher ao escolher alguém.
        setPeople((current) =>
          [...new Map([...current, ...result.people].map((person) => [person.id, person])).values()].sort((a, b) =>
            a.name.localeCompare(b.name, 'pt-BR')
          )
        );
      })
      .catch((reason) => {
        if (active) {
          setList({ items: [], total: 0, people: [] });
          setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o registro.');
        }
      });
    return () => {
      active = false;
    };
  }, [filter]);

  const preset = (days: number) =>
    setFilter((current) => ({ ...current, from: dayOf(new Date(Date.now() - (days - 1) * 86_400_000)), to: today }));

  return (
    <section
      className="operations-module store-tool activity-panel"
      style={{ '--module-accent': '#c5fc14' } as CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Segurança</p>
        <h1>Registro de atividades</h1>
        <span>
          Quem cancelou pedidos, mexeu em preços, cupons, caixa, equipe e configurações, e quando. Fica guardado por{' '}
          {ACTIVITY_RETENTION_DAYS} dias.
        </span>
      </header>

      <div className="store-tool-periods">
        <button type="button" onClick={() => preset(1)}>
          Hoje
        </button>
        <button type="button" onClick={() => preset(7)}>
          7 dias
        </button>
        <button type="button" onClick={() => preset(30)}>
          30 dias
        </button>
        <span className="store-tool-dates">
          <input
            type="date"
            aria-label="De"
            value={filter.from}
            max={filter.to}
            onChange={(event) => event.target.value && setFilter({ ...filter, from: event.target.value })}
          />{' '}
          até{' '}
          <input
            type="date"
            aria-label="Até"
            value={filter.to}
            min={filter.from}
            max={today}
            onChange={(event) => event.target.value && setFilter({ ...filter, to: event.target.value })}
          />
        </span>
      </div>
      <div className="activity-filters">
        <label>
          <span>Pessoa</span>
          <select value={filter.user} onChange={(event) => setFilter({ ...filter, user: event.target.value })}>
            <option value="">Todas</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={filter.category} onChange={(event) => setFilter({ ...filter, category: event.target.value })}>
            <option value="">Todos</option>
            {ACTIVITY_CATEGORIES.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!list && <LoadingRows label="Carregando o registro…" />}
      {list && list.items.length === 0 && !error && (
        <p className="store-tool-empty">
          <strong>Nada registrado neste filtro.</strong> Experimente ampliar o período ou limpar a pessoa e o tipo.
        </p>
      )}
      {list && list.items.length > 0 && (
        <>
          <div className="store-tool-table-wrap">
            <table className="store-tool-table activity-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Quem</th>
                  <th>O que fez</th>
                  <th>Detalhes</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => (
                  <tr key={item.id}>
                    <td className="activity-when">{when(item.at)}</td>
                    <td>
                      <strong>{item.userName}</strong>
                      <br />
                      <small>{ROLE_INFO[item.userRole as TeamRole]?.name ?? item.userRole}</small>
                    </td>
                    <td>
                      {ACTIVITY_ACTIONS[item.action]?.label ?? item.action}
                      <br />
                      <em className="store-tool-badge is-muted">
                        {ACTIVITY_CATEGORIES.find((category) => category.id === item.category)?.label ?? item.category}
                      </em>
                    </td>
                    <td>{item.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="store-tool-hint">
            {list.total > list.items.length
              ? `Mostrando os ${list.items.length} mais recentes de ${list.total} registros. Estreite o período para ver os demais.`
              : `${list.total} ${list.total === 1 ? 'registro' : 'registros'} no filtro.`}
          </p>
        </>
      )}
    </section>
  );
}
