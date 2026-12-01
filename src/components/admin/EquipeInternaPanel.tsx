import { useEffect, useState, type FormEvent } from 'react';
import { api, type StaffMember } from '../../services/api/client';
import { STAFF_ROLES, staffRoleLabel, type StaffRole } from '../../config/equipeInterna';
import { useAppSession } from '../../context/session';

const enderecoSistema = () =>
  (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.replace(/\/$/, '') || window.location.origin;
const formatDay = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
const formatWhen = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Mensagem para o funcionário com o acesso (a senha aparece uma vez só). */
function mensagemFuncionario(nome: string, email: string, senha: string, funcao: StaffRole) {
  const primeiro = nome.trim().split(/\s+/)[0] || nome;
  return [
    `Olá, ${primeiro}! Seu acesso à equipe Delivery das Quebradas (${staffRoleLabel(funcao)}) está pronto.`,
    '',
    `Entre em: ${enderecoSistema()}/login`,
    `E-mail: ${email}`,
    `Senha provisória: ${senha}`,
    '',
    'Depois de entrar, troque a senha em "Minha senha", no topo do painel.'
  ].join('\n');
}

/**
 * Equipe interna (só o administrador): cadastra funcionários com a função (atendente, dev frontend, dev backend),
 * troca a função, torna administrador com um clique (e tira), remove o acesso e mostra o registro do que a equipe fez.
 */
export function EquipeInternaPanel() {
  const { user: eu } = useAppSession();
  /** Resultado da última promoção (com o "Desfazer") ou de quem deixou de ser administrador. */
  const [aviso, setAviso] = useState<{ texto: string; desfazer?: StaffMember } | null>(null);
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [entries, setEntries] = useState<{ id: string; email: string; action: string; detail: string; at: string }[]>(
    []
  );
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [criado, setCriado] = useState<{ member: StaffMember; senha: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [busy, setBusy] = useState('');

  const load = () => {
    void api
      .staffList()
      .then((result) => setStaff(result.staff))
      .catch((reason) => setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar a equipe.'));
    void api
      .staffAudit()
      .then((result) => setEntries(result.entries))
      .catch(() => undefined);
  };
  useEffect(load, []);

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formulario = event.currentTarget;
    const dados = new FormData(formulario);
    setEnviando(true);
    setErro('');
    try {
      const resposta = await api.staffCreate({
        name: String(dados.get('name') ?? ''),
        email: String(dados.get('email') ?? ''),
        role: String(dados.get('role') ?? '') as StaffRole
      });
      setCriado({ member: resposta.staff, senha: resposta.password });
      setCopiado(false);
      formulario.reset();
      load();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível cadastrar.');
    } finally {
      setEnviando(false);
    }
  }

  const trocarFuncao = async (member: StaffMember, role: StaffRole) => {
    setBusy(member.id);
    try {
      await api.staffChangeRole(member.id, role);
      load();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível trocar a função.');
    } finally {
      setBusy('');
    }
  };

  const tornarAdmin = async (member: StaffMember) => {
    setBusy(member.id);
    setErro('');
    try {
      await api.staffMakeAdmin(member.id);
      setAviso({
        texto: `${member.name} agora é administrador e vê todo o painel. No primeiro acesso, ativa a verificação em duas etapas.`,
        desfazer: member
      });
      load();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível tornar administrador.');
    } finally {
      setBusy('');
    }
  };

  const tirarAdmin = async (member: StaffMember) => {
    setBusy(member.id);
    setErro('');
    try {
      await api.staffRemoveAdmin(member.id);
      setAviso({
        texto: member.staffRole
          ? `${member.name} deixou de ser administrador e volta a ver só a área de ${staffRoleLabel(member.staffRole)}.`
          : `${member.name} deixou de ser administrador.`
      });
      load();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível tirar o acesso de administrador.');
    } finally {
      setBusy('');
    }
  };

  const remover = async (member: StaffMember) => {
    if (!window.confirm(`Remover o acesso de ${member.name} (${member.email})? A pessoa sai do sistema na hora.`))
      return;
    setBusy(member.id);
    try {
      await api.staffRemove(member.id);
      load();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível remover.');
    } finally {
      setBusy('');
    }
  };

  const mensagem = criado
    ? mensagemFuncionario(criado.member.name, criado.member.email, criado.senha, criado.member.role as StaffRole)
    : '';

  return (
    <>
      <section className="admin-nova-conta" aria-labelledby="novo-funcionario">
        <header>
          <div>
            <h2 id="novo-funcionario">Novo funcionário</h2>
            <p>Cada função só vê a sua parte do painel. O sistema gera uma senha provisória.</p>
          </div>
        </header>
        <form onSubmit={enviar}>
          <label>
            <span>Nome</span>
            <input name="name" required autoComplete="off" placeholder="Ex.: Carla Lima" />
          </label>
          <label>
            <span>E-mail</span>
            <input name="email" type="email" required autoComplete="off" placeholder="carla@email.com" />
          </label>
          <label>
            <span>Função</span>
            <select name="role" required defaultValue="attendant">
              {STAFF_ROLES.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.label}
                </option>
              ))}
            </select>
          </label>
          <div className="admin-nova-conta-acoes">
            <button type="submit" className="primary" disabled={enviando}>
              {enviando ? 'Cadastrando…' : 'Cadastrar e gerar senha'}
            </button>
          </div>
        </form>
        <ul className="admin-funcoes">
          {STAFF_ROLES.map((role) => (
            <li key={role.id}>
              <b>{role.label}:</b> {role.description}
            </li>
          ))}
        </ul>
        {criado && (
          <div className="admin-nova-conta-pronta" role="status">
            <p>
              <strong>Acesso criado para {criado.member.email}.</strong> Envie agora: a senha não aparece de novo.
            </p>
            <dl>
              <div>
                <dt>E-mail</dt>
                <dd>{criado.member.email}</dd>
              </div>
              <div>
                <dt>Senha provisória</dt>
                <dd>
                  <code>{criado.senha}</code>
                </dd>
              </div>
            </dl>
            <div className="admin-nova-conta-acoes">
              <button
                type="button"
                className="primary"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(mensagem)
                    .then(() => setCopiado(true))
                    .catch(() => undefined)
                }
              >
                {copiado ? 'Mensagem copiada' : 'Copiar mensagem'}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(mensagem)}`} target="_blank" rel="noopener noreferrer">
                Enviar pelo WhatsApp
              </a>
              <button type="button" onClick={() => setCriado(null)}>
                Concluir
              </button>
            </div>
          </div>
        )}
      </section>

      {erro && (
        <p className="admin-error" role="alert">
          {erro}
        </p>
      )}
      {aviso && (
        <p className="admin-aviso" role="status">
          <span>{aviso.texto}</span>
          {aviso.desfazer && (
            <button
              type="button"
              disabled={busy === aviso.desfazer.id}
              onClick={() => {
                const pessoa = aviso.desfazer!;
                void tirarAdmin(pessoa);
              }}
            >
              Desfazer
            </button>
          )}
          <button type="button" aria-label="Fechar aviso" onClick={() => setAviso(null)}>
            ×
          </button>
        </p>
      )}
      {!staff && !erro && <p className="admin-empty ui-loading">Carregando…</p>}

      <div className="admin-list">
        {staff?.map((member) => (
          <article key={member.id} className="admin-user">
            <header>
              <div>
                <strong>{member.name}</strong>
                <small>
                  {member.email} · desde {formatDay(member.createdAt)}
                  {member.senhaProvisoria ? ' · ainda com a senha provisória' : ''}
                </small>
              </div>
              <span className="admin-badges">
                <em className={`admin-badge${member.role === 'admin' ? ' is-admin' : ''}`}>
                  {member.role === 'admin' ? 'Administrador' : staffRoleLabel(member.role)}
                </em>
              </span>
            </header>
            {member.role === 'admin' && (
              <footer>
                <small className="admin-origem">
                  {member.adminSource === 'server'
                    ? 'Administrador principal: ninguém tira este acesso pelo painel.'
                    : `Promovido${member.adminGrantedAt ? ` em ${formatDay(member.adminGrantedAt)}` : ''}${member.adminGrantedBy ? ` por ${member.adminGrantedBy}` : ''}${member.staffRole ? `. Antes: ${staffRoleLabel(member.staffRole)}` : ''}.`}
                </small>
                {member.adminSource === 'panel' && member.id !== eu?.id && (
                  <button type="button" disabled={busy === member.id} onClick={() => void tirarAdmin(member)}>
                    Tirar de administrador
                  </button>
                )}
              </footer>
            )}
            {member.role !== 'admin' && (
              <footer>
                <button
                  type="button"
                  className="primary"
                  disabled={busy === member.id}
                  onClick={() => void tornarAdmin(member)}
                >
                  Tornar administrador
                </button>
                <label className="admin-staff-role">
                  <span>Função</span>
                  <select
                    value={member.role}
                    disabled={busy === member.id}
                    onChange={(event) => void trocarFuncao(member, event.target.value as StaffRole)}
                  >
                    {STAFF_ROLES.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" disabled={busy === member.id} onClick={() => void remover(member)}>
                  Remover acesso
                </button>
              </footer>
            )}
          </article>
        ))}
      </div>

      <section className="admin-auditoria" aria-labelledby="auditoria">
        <h2 id="auditoria">O que a equipe fez</h2>
        {entries.length ? (
          <ul>
            {entries.slice(0, 60).map((entry) => (
              <li key={entry.id}>
                <time>{formatWhen(entry.at)}</time> <b>{entry.email}</b> · {entry.action}
                {entry.detail ? ` · ${entry.detail}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-empty">Nada registrado ainda.</p>
        )}
      </section>
    </>
  );
}
