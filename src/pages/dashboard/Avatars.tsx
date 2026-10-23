import type { AgentId } from '../../types';

export function ProfileAvatar({ src, initials, large = false }: { src?: string; initials: string; large?: boolean }) {
  return (
    <span className={`account-avatar${large ? ' large' : ''}`}>
      {src ? <img src={src} alt="" /> : initials}
    </span>
  );
}

export function AgentAvatar({ id, large = false }: { id: AgentId; large?: boolean }) {
  return <span className={`agent-face agent-face-${id}${large ? ' large' : ''}`} aria-hidden="true" />;
}
