import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
 * Estado vazio de uma lista ou painel: ilustração leve (SVG de traço, com as cores do tema),
 * título, texto e, se houver, uma ação. `icon` escolhe o desenho do cartão central.
 * `compact` serve para vazios dentro de uma área já pequena (ex.: filtros sem resultado).
 */
export function EmptyState({
  icon = 'inbox',
  title,
  children,
  action,
  compact = false
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`ui-empty empty-state${compact ? ' is-compact' : ''}`}>
      <div className="empty-art" aria-hidden="true">
        <svg viewBox="0 0 132 100" focusable="false">
          <ellipse className="art-floor" cx="66" cy="91" rx="36" ry="5" />
          <circle className="art-ring" cx="66" cy="47" r="44" />
          <path className="art-spark" d="m22 26 2.2 5.6 5.6 2.2-5.6 2.2L22 41.6l-2.2-5.6-5.6-2.2 5.6-2.2Z" />
          <circle className="art-dot is-blue" cx="113" cy="28" r="3.6" />
          <circle className="art-dot is-lime" cx="106" cy="74" r="2.6" />
          <circle className="art-dot is-amber" cx="20" cy="70" r="2.8" />
        </svg>
        <span className="empty-art-tile">
          <Icon name={icon} />
        </span>
      </div>
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
