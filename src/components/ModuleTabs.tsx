import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { aliasTab } from '../pages/dashboard/moduleCatalog';

/**
 * Aba aberta numa tela com abas, guardada no endereço (/dashboard?tela=robo-do-whatsapp&aba=avisos):
 * recarregar mantém a aba, e os endereços antigos (?tela=avisos) abrem direto na aba certa.
 */
export function useModuleTab<T extends string>(slug: string, tabs: readonly T[], fallback: T) {
  const location = useLocation();
  const navigate = useNavigate();
  const fromUrl = (): T => {
    const params = new URLSearchParams(location.search);
    const wanted = params.get('aba') || aliasTab(params.get('tela') ?? '') || '';
    return (tabs as readonly string[]).includes(wanted) ? (wanted as T) : fallback;
  };
  const [tab, setTab] = useState<T>(fromUrl);
  // O endereço mudou por fora (link antigo, outro botão): a aba acompanha.
  useEffect(() => {
    setTab(fromUrl());
    // Só o endereço decide; as listas de abas são fixas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);
  const change = (next: T) => {
    setTab(next);
    navigate({ pathname: '/dashboard', search: `?tela=${slug}&aba=${next}` }, { replace: true });
  };
  return [tab, change] as const;
}

export type ModuleTab = { id: string; label: string; render: () => ReactNode };

/**
 * Tela que junta outras como abas (ex.: Robô do WhatsApp = respostas, avisos e atendente de IA).
 * Um cabeçalho só; cada aba mostra a tela antiga sem o cabeçalho dela (prop `embedded`).
 */
export function ModuleTabs({
  slug,
  eyebrow,
  title,
  description,
  tabs,
  onBack
}: {
  slug: string;
  eyebrow: string;
  title: string;
  description: string;
  tabs: ModuleTab[];
  onBack: () => void;
}) {
  const ids = tabs.map((item) => item.id);
  const [tab, setTab] = useModuleTab(slug, ids, ids[0]);
  const active = tabs.find((item) => item.id === tab) ?? tabs[0];
  return (
    <section className="operations-module store-tool module-tabs">
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>{eyebrow}</p>
        <h1>{title}</h1>
        <span>{description}</span>
      </header>
      <nav className="store-tool-tabs module-tabs-nav" role="tablist" aria-label={title}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === active.id}
            className={item.id === active.id ? 'active' : ''}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="module-tabs-body" role="tabpanel" aria-label={active.label}>
        {active.render()}
      </div>
    </section>
  );
}
