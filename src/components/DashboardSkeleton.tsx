import { Skeleton } from './motion';
import { WindowChrome } from './ui';

/** Estrutura cinza que ocupa o lugar do dashboard enquanto o diagnóstico carrega. */
export function DashboardSkeleton() {
  return (
    <div className="system-desktop">
      <div className="system-window">
        <WindowChrome title="MaisPedidos" context="Carregando" />
        <div className="app-shell" aria-busy="true" aria-live="polite">
          <aside>
            <Skeleton className="skeleton-logo" />
            <div className="skeleton-nav">
              <Skeleton className="skeleton-line" />
              <Skeleton className="skeleton-line" />
              <Skeleton className="skeleton-line" />
            </div>
          </aside>
          <main className="dashboard">
            <header>
              <div>
                <Skeleton className="skeleton-line skeleton-line-sm" />
                <Skeleton className="skeleton-title" />
                <Skeleton className="skeleton-line skeleton-line-md" />
              </div>
              <Skeleton className="skeleton-button" />
            </header>
            <section className="overview">
              <div className="card score-card skeleton-card">
                <Skeleton className="skeleton-line skeleton-line-sm" />
                <Skeleton className="skeleton-score" />
                <Skeleton className="skeleton-line skeleton-line-sm" />
              </div>
              <div className="metric-grid">
                {[0, 1, 2, 3, 4].map((item) => (
                  <div className="card skeleton-card" key={item}>
                    <Skeleton className="skeleton-line skeleton-line-sm" />
                    <Skeleton className="skeleton-line skeleton-line-md" />
                  </div>
                ))}
              </div>
            </section>
            <section className="diagnostic">
              <div>
                <Skeleton className="skeleton-line skeleton-line-sm" />
                <Skeleton className="skeleton-title" />
                <div className="card skeleton-card skeleton-block">
                  <Skeleton className="skeleton-line skeleton-line-md" />
                  <Skeleton className="skeleton-line" />
                  <Skeleton className="skeleton-line skeleton-line-lg" />
                </div>
              </div>
              <div className="card skeleton-card">
                <Skeleton className="skeleton-line skeleton-line-md" />
                {[0, 1, 2, 3, 4, 5].map((item) => (
                  <div className="skeleton-bar" key={item}>
                    <Skeleton className="skeleton-line skeleton-line-sm" />
                    <Skeleton className="skeleton-line" />
                  </div>
                ))}
              </div>
            </section>
            <span className="visually-hidden">Carregando o seu diagnóstico.</span>
          </main>
        </div>
      </div>
    </div>
  );
}
