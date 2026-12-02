import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { ThemeToggle } from '../../components/ThemeToggle';
import { useOnline } from '../../components/ui';
import { StatusDaLoja } from './StatusDaLoja';

/**
 * Barra de topo do painel: a loja e o status dela (aberta, pausada, fechada, com a pausa rápida), a conexão, as
 * conversas com os clientes, o suporte, o tema e os avisos de pedido. No celular, o botão abre o trilho.
 */
export function PainelTopo({
  loja,
  tela,
  podeMudarStatus,
  menuAberto,
  onMenu,
  onConversas,
  onSuporte,
  naoLidas = 0,
  children
}: {
  loja: string;
  tela: string;
  podeMudarStatus: boolean;
  menuAberto: boolean;
  onMenu: () => void;
  onConversas: () => void;
  onSuporte: () => void;
  naoLidas?: number;
  children?: ReactNode;
}) {
  const online = useOnline();
  return (
    <header className="painel-topo">
      <button
        type="button"
        className="topo-menu"
        aria-label={menuAberto ? 'Fechar menu' : 'Abrir menu'}
        aria-expanded={menuAberto}
        aria-controls="dashboard-nav"
        onClick={onMenu}
      >
        <Icon name={menuAberto ? 'close' : 'menu'} />
      </button>
      <div className="topo-loja">
        <strong>{loja}</strong>
        <span>{tela}</span>
      </div>
      <StatusDaLoja podeMudar={podeMudarStatus} />
      <div className="topo-acoes window-end">
        <span className={`topo-conexao${online ? '' : ' is-offline'}`} aria-live="polite">
          <i aria-hidden="true" />
          {online ? 'Online' : 'Sem internet'}
        </span>
        <button type="button" className="topo-botao" onClick={onConversas} title="Conversas com os clientes">
          <Icon name="chat" />
          <span className="sr-only">Conversas</span>
          {naoLidas > 0 && <b>{naoLidas > 99 ? '99+' : naoLidas}</b>}
        </button>
        <button type="button" className="topo-botao" onClick={onSuporte} title="Suporte">
          <Icon name="phone" />
          <span className="sr-only">Suporte</span>
        </button>
        {children}
        <ThemeToggle />
      </div>
    </header>
  );
}
