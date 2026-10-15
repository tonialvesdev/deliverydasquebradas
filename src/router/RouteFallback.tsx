/** Tela mínima exibida enquanto o pedaço de código da rota é baixado. */
export function RouteFallback() {
  return (
    <main className="loader" role="status" aria-live="polite">
      <div className="route-fallback">
        <span className="route-fallback-mark" aria-hidden="true" />
        <p>Carregando...</p>
      </div>
    </main>
  );
}
