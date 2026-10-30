import { LoadingRows } from './ui';

/**
 * Carregamento dos módulos do painel (PDV, mapa, CRM…): cada um é baixado só quando aberto.
 * Mesmas linhas-esqueleto das listas, para a tela não "piscar" entre o clique e o conteúdo.
 */
export function PanelFallback({ label = 'Carregando o módulo…' }: { label?: string }) {
  return (
    <section className="panel-fallback" aria-busy="true">
      <LoadingRows label={label} rows={4} />
    </section>
  );
}
