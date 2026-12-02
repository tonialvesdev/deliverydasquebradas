import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../../components/Icon';
import type { DashboardData } from '../../types';
import { StoreSwitcher } from '../../components/lojas/StoreSwitcher';
import { ProfileAvatar } from './Avatars';
import { allowedArea, entryArea, entryBySlug, type ModuleEntry } from './moduleCatalog';
import type { ModuleCounters } from './moduleCounters';

/** Os destinos do trilho, na ordem: o que a loja usa no dia a dia primeiro, as configurações por último. */
export const TRILHO: { slug: string; label: string; icon: IconName }[] = [
  { slug: 'pdv', label: 'Pedidos', icon: 'receipt' },
  { slug: 'historico', label: 'Histórico', icon: 'doc' },
  { slug: 'cardapio', label: 'Cardápio', icon: 'list' },
  { slug: 'horarios', label: 'Horários', icon: 'clock' },
  { slug: 'entregadores', label: 'Entregadores', icon: 'scooter' },
  { slug: 'cozinha', label: 'Cozinha', icon: 'flame' },
  { slug: 'configuracoes', label: 'Ajustes', icon: 'gear' }
];

/**
 * Trilho do painel: uma coluna estreita de ícones com o nome embaixo, sempre à vista. Em cima, a marca; embaixo,
 * "Conheça os planos" e a conta (editar o delivery, atualizações do app, sair).
 */
export function PainelTrilho({
  data,
  initials,
  activeSlug,
  counters,
  open,
  onOpen,
  onOpenPlans,
  onEditAccount,
  onLeave
}: {
  data: DashboardData;
  initials: string;
  activeSlug: string;
  counters: ModuleCounters;
  /** Celular: o trilho abre por cima da tela. */
  open: boolean;
  onOpen: (entry: ModuleEntry) => void;
  onOpenPlans: () => void;
  onEditAccount: () => void;
  onLeave: () => void;
}) {
  const navigate = useNavigate();
  const { access } = data;
  const [contaAberta, setContaAberta] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  const [versao, setVersao] = useState('');
  const [verificando, setVerificando] = useState(false);
  const atualizacoes = typeof window !== 'undefined' && Boolean(window.deliverydqDesktop?.verificarAtualizacoes);

  useEffect(() => {
    void window.deliverydqDesktop
      ?.versao?.()
      .then(setVersao)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!contaAberta) return;
    const fora = (event: PointerEvent) => {
      if (!caixa.current?.contains(event.target as Node)) setContaAberta(false);
    };
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContaAberta(false);
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [contaAberta]);

  const destinos = TRILHO.map((item) => ({ ...item, entry: entryBySlug(item.slug) })).filter(
    (item): item is typeof item & { entry: ModuleEntry } =>
      Boolean(item.entry) && allowedArea(access.permissions, entryArea(item.entry!))
  );

  return (
    <aside id="dashboard-nav" className={`painel-trilho${open ? ' is-open' : ''}`} aria-label="Menu do painel">
      <div className="trilho-marca" aria-hidden="true">
        <img src="/logo-icone.png" alt="" />
      </div>
      <nav className="trilho-itens">
        {destinos.map((item) => {
          const ativo = activeSlug === item.slug;
          const contagem = item.entry.counter ? counters[item.entry.counter] : undefined;
          return (
            <button
              key={item.slug}
              type="button"
              className={`trilho-item${ativo ? ' is-ativo' : ''}`}
              aria-current={ativo ? 'page' : undefined}
              title={item.entry.description}
              onClick={() => onOpen(item.entry)}
            >
              <span className="trilho-icone" aria-hidden="true">
                <Icon name={item.icon} />
                {contagem ? <b>{contagem > 99 ? '99+' : contagem}</b> : null}
              </span>
              <span className="trilho-nome">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="trilho-rodape">
        {access.isAdmin && (
          <button type="button" className="trilho-item" title="Clientes e planos" onClick={() => navigate('/admin')}>
            <span className="trilho-icone" aria-hidden="true">
              <Icon name="shield" />
            </span>
            <span className="trilho-nome">Admin</span>
          </button>
        )}
        {allowedArea(access.permissions, 'plans') && (
          <button type="button" className="trilho-planos" title="Conheça os planos" onClick={onOpenPlans}>
            <Icon name="sparkles" />
            <span>Conheça os planos</span>
          </button>
        )}
        <div className="trilho-conta" ref={caixa}>
          <button
            type="button"
            className="trilho-avatar"
            aria-expanded={contaAberta}
            aria-haspopup="dialog"
            aria-label="Conta"
            title={data.user.name}
            onClick={() => setContaAberta((atual) => !atual)}
          >
            <ProfileAvatar src={data.user.avatarUrl} initials={initials} />
          </button>
          {contaAberta && (
            <div className="trilho-conta-painel" role="dialog" aria-label="Opções da conta">
              <header>
                <ProfileAvatar src={data.user.avatarUrl} initials={initials} large />
                <div>
                  <strong>{data.user.name}</strong>
                  <small>{data.user.email}</small>
                </div>
              </header>
              <button
                type="button"
                onClick={() => {
                  setContaAberta(false);
                  onEditAccount();
                }}
              >
                <Icon name="user" />
                {access.permissions.includes('settings') ? 'Dados da loja e conta' : 'Minha conta'}
              </button>
              {atualizacoes && (
                <button
                  type="button"
                  disabled={verificando}
                  onClick={async () => {
                    setVerificando(true);
                    await window.deliverydqDesktop?.verificarAtualizacoes?.().catch(() => undefined);
                    setVerificando(false);
                  }}
                >
                  <Icon name="download" />
                  {verificando ? 'Verificando…' : 'Verificar atualizações'}
                </button>
              )}
              {/* Várias lojas na mesma conta: só aparece quando o administrador liberou mais de uma. */}
              <StoreSwitcher />
              <button type="button" onClick={onLeave}>
                <Icon name="logout" />
                Sair
              </button>
              {versao && <small>App para Windows · versão {versao}</small>}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
