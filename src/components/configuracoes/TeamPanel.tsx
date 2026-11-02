import { useEffect, useState, type FormEvent } from 'react';
import { api, type MemberRole, type TeamMember } from '../../services/api/client';
import { MEMBER_ROLES, ROLE_INFO } from '../../config/equipe';
import { LoadingRows } from '../ui';

/** Equipe: funcionários com acesso ao sistema e o papel de cada um. Só o dono vê. */
export function TeamPanel({ onBack }: { onBack: () => void }) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('attendant');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  /** Link para criar a senha, mostrado depois de cadastrar ou gerar de novo. */
  const [link, setLink] = useState<{ memberId: string; url: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const load = () =>
    api
      .team()
      .then(({ members: list }) => setMembers(list))
      .catch((reason) => {
        setMembers([]);
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar a equipe.');
      });
  useEffect(() => {
    void load();
  }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await api.addTeamMember({ name: name.trim(), email: email.trim(), role });
      setMembers((current) => [...(current ?? []), result.member]);
      setLink({ memberId: result.member.id, url: result.link });
      setMessage(
        `Cadastro de ${result.member.name} feito. Envie o link abaixo para a pessoa criar a senha (vale ${result.expiresInDays} dias).`
      );
      setName('');
      setEmail('');
      setRole('attendant');
      setFormOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível cadastrar.');
    } finally {
      setSaving(false);
    }
  };

  const changeRole = async (member: TeamMember, next: MemberRole) => {
    setError('');
    setMessage('');
    try {
      const { member: saved } = await api.updateTeamMember(member.id, next);
      setMembers((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));
      setMessage(
        `${saved.name} agora é ${ROLE_INFO[next].name.toLowerCase()}. Vale a partir da próxima tela que a pessoa abrir.`
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível alterar.');
    }
  };

  const newLink = async (member: TeamMember) => {
    setError('');
    setMessage('');
    try {
      const result = await api.teamMemberLink(member.id);
      setLink({ memberId: member.id, url: result.link });
      setMessage(
        `Link novo para ${member.name} criar a senha (vale ${result.expiresInDays} dias). O link anterior deixou de valer.`
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o link.');
    }
  };

  const remove = async (member: TeamMember) => {
    setError('');
    setMessage('');
    try {
      await api.removeTeamMember(member.id);
      setMembers((current) => (current ?? []).filter((item) => item.id !== member.id));
      if (link?.memberId === member.id) setLink(null);
      setMessage(`${member.name} saiu da equipe e não tem mais acesso.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível remover.');
    } finally {
      setConfirmRemove(null);
    }
  };

  return (
    <section
      className="operations-module store-tool team-panel"
      style={{ '--module-accent': '#2457c5' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Configurações</p>
        <h1>Equipe</h1>
        <span>
          Cadastre quem trabalha com você. Cada pessoa entra com o próprio e-mail e senha e só vê o que o papel dela
          permite.
        </span>
      </header>

      <div className="team-roles">
        {MEMBER_ROLES.map((item) => (
          <article key={item}>
            <strong>{ROLE_INFO[item].name}</strong>
            <span>{ROLE_INFO[item].description}</span>
          </article>
        ))}
      </div>

      <div className="store-tool-toolbar">
        <button
          type="button"
          className="store-tool-primary"
          onClick={() => {
            setFormOpen(true);
            setError('');
            setMessage('');
          }}
          disabled={formOpen}
        >
          + Adicionar pessoa
        </button>
      </div>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="store-tool-message" role="status">
          {message}
        </p>
      )}
      {link && (
        <div className="team-link">
          <input
            readOnly
            value={link.url}
            onFocus={(event) => event.target.select()}
            aria-label="Link para criar a senha"
          />
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(link.url);
              setMessage('Link copiado. Envie pelo WhatsApp para o funcionário.');
            }}
          >
            Copiar link
          </button>
        </div>
      )}

      {formOpen && (
        <form className="store-tool-form" onSubmit={add}>
          <h2>Nova pessoa na equipe</h2>
          <div className="store-tool-grid">
            <label>
              <span>Nome</span>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus />
            </label>
            <label>
              <span>E-mail (para entrar)</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={120}
                required
              />
            </label>
            <fieldset className="store-tool-segmented">
              <legend>Papel</legend>
              {MEMBER_ROLES.map((item) => (
                <label key={item} className={role === item ? 'active' : ''}>
                  <input type="radio" name="papel" checked={role === item} onChange={() => setRole(item)} />
                  {ROLE_INFO[item].name}
                </label>
              ))}
            </fieldset>
          </div>
          <p className="store-tool-hint">{ROLE_INFO[role].description}</p>
          <div className="store-tool-actions">
            <button type="button" onClick={() => setFormOpen(false)} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="store-tool-primary" disabled={saving}>
              {saving ? 'Cadastrando…' : 'Cadastrar e gerar link'}
            </button>
          </div>
        </form>
      )}

      {members === null && <LoadingRows />}
      {members && (
        <div className="team-list">
          {members.map((member) => (
            <article key={member.id} className="team-member">
              <span className="team-avatar" aria-hidden="true">
                {member.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <div className="team-member-info">
                <strong>
                  {member.name}
                  {member.isYou ? ' (você)' : ''}
                </strong>
                <small>{member.email}</small>
                {member.pending && <em className="store-tool-badge is-paused">Ainda não criou a senha</em>}
              </div>
              {member.role === 'owner' ? (
                <span className="team-owner">Dono</span>
              ) : (
                <div className="team-member-actions">
                  <select
                    value={member.role}
                    onChange={(event) => void changeRole(member, event.target.value as MemberRole)}
                    aria-label={`Papel de ${member.name}`}
                  >
                    {MEMBER_ROLES.map((item) => (
                      <option key={item} value={item}>
                        {ROLE_INFO[item].name}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void newLink(member)}>
                    {member.pending ? 'Novo link de convite' : 'Link para trocar a senha'}
                  </button>
                  {confirmRemove === member.id ? (
                    <span className="store-tool-confirm">
                      <span>Remover {member.name}?</span>
                      <button type="button" onClick={() => setConfirmRemove(null)}>
                        Não
                      </button>
                      <button type="button" className="danger" onClick={() => void remove(member)}>
                        Remover
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="danger-text" onClick={() => setConfirmRemove(member.id)}>
                      Remover
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <p className="store-tool-hint">
        Quem é removido perde o acesso na hora. Os pedidos que a pessoa lançou continuam no sistema.
      </p>
    </section>
  );
}
