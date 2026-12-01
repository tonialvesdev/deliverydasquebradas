import { useEffect, useState } from 'react';
import { MIN_PASSWORD_LENGTH } from '../../config/conta';
import { Link } from 'react-router-dom';
import { squareImage } from '../../utils/image';
import { ProfileAvatar } from './Avatars';
import { BackupSettings } from './BackupSettings';
import { RetentionSettings } from './RetentionSettings';
import { PrivacyRows, TwoFactorRow } from './SecuritySettings';
import { api } from '../../services/api/client';
import { useAppSession } from '../../context/session';
import type { Business, DashboardData } from '../../types';
import { Icon } from '../../components/Icon';
import { describePlan } from '../../config/planos';
import { SENHA_TROCADA } from './SenhaProvisoriaBanner';
import { ContatosLoja } from './ContatosLoja';

/** Troca de senha de quem está logado. Ao trocar, as outras sessões abertas deixam de valer. */
function ChangePasswordRow() {
  const { user, signIn } = useAppSession();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const next = String(data.get('newPassword') ?? '');
    if (next !== String(data.get('confirm') ?? '')) return setFeedback('As duas senhas novas não são iguais.');
    setSaving(true);
    setFeedback('');
    try {
      const result = await api.changePassword(String(data.get('currentPassword') ?? ''), next);
      if (user) signIn({ ...user, token: result.token });
      // O aviso de senha provisória do painel some na hora.
      window.dispatchEvent(new Event(SENHA_TROCADA));
      form.reset();
      setOpen(false);
      setFeedback(result.message);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Não foi possível alterar a senha.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`settings-row location-row${open ? ' is-editing' : ''}`}>
      <span>Senha</span>
      {open ? (
        <form className="location-editor password-editor" onSubmit={submit}>
          <label>
            <span>Senha atual</span>
            <input name="currentPassword" type="password" autoComplete="current-password" required autoFocus />
          </label>
          <label>
            <span>Senha nova</span>
            <input
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
            />
          </label>
          <label>
            <span>Repita a senha nova</span>
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              required
            />
          </label>
          <div className="location-actions">
            <button type="submit" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setOpen(false);
                setFeedback('');
              }}
            >
              Cancelar
            </button>
          </div>
          {feedback && (
            <small className="location-feedback" role="alert">
              {feedback}
            </small>
          )}
        </form>
      ) : (
        <>
          <div className="settings-value">
            <strong>••••••••••••</strong>
            <small>{feedback || 'Guardada com criptografia; nem o suporte consegue ver'}</small>
          </div>
          <button
            type="button"
            onClick={() => {
              setFeedback('');
              setOpen(true);
            }}
          >
            Alterar senha
          </button>
        </>
      )}
    </div>
  );
}

/** Foto de perfil: quadrada, 320 px. */
const resizeAvatar = (file: File) => squareImage(file, { size: 320, maxBytes: 5 * 1024 * 1024 });

type AccountSection = 'profile' | 'security' | 'billing' | 'integrations' | 'privacy' | 'backup';

/** canManage: mexe nos dados do delivery e integrações. canSeePlan: plano e cópias de segurança (dono). */
export function AccountSettings({
  data,
  initials,
  canManage = true,
  canSeePlan = true,
  onBack,
  onAvatarChange,
  onLocationChange,
  onIntegrationsChange,
  onBusinessChange
}: {
  data: DashboardData;
  initials: string;
  canManage?: boolean;
  canSeePlan?: boolean;
  onBack: () => void;
  onAvatarChange: (avatarUrl: string) => Promise<void>;
  onLocationChange: (location: Pick<Business, 'name' | 'city' | 'state'>) => Promise<void>;
  onIntegrationsChange: (channels: Partial<Pick<Business, 'instagram' | 'whatsapp'>>) => Promise<void>;
  /** Loja atualizada por fora do formulário (ex.: número confirmado por código). */
  onBusinessChange?: (business: Business) => void;
}) {
  const [section, setSection] = useState<AccountSection>('profile');
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarFeedback, setAvatarFeedback] = useState('');
  const [locationEditing, setLocationEditing] = useState(false);
  const [locationSaving, setLocationSaving] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState('');
  const [storeName, setStoreName] = useState(data.business.name || '');
  const [city, setCity] = useState(data.business.city || '');
  const [state, setState] = useState(data.business.state || '');
  const [instagram, setInstagram] = useState(data.business.instagram || '');
  const [whatsapp, setWhatsapp] = useState(data.business.whatsapp || '');
  const [integrationSaving, setIntegrationSaving] = useState<'instagram' | 'whatsapp' | null>(null);
  const [integrationFeedback, setIntegrationFeedback] = useState<Partial<Record<'instagram' | 'whatsapp', string>>>({});
  const planSituation = describePlan(data.access);

  const changeAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAvatarSaving(true);
    setAvatarFeedback('');
    try {
      await onAvatarChange(await resizeAvatar(file));
      setAvatarFeedback('Foto atualizada.');
    } catch (error) {
      setAvatarFeedback(error instanceof Error ? error.message : 'Não foi possível atualizar a foto.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarSaving(true);
    setAvatarFeedback('');
    try {
      await onAvatarChange('');
      setAvatarFeedback('Foto removida.');
    } catch (error) {
      setAvatarFeedback(error instanceof Error ? error.message : 'Não foi possível remover a foto.');
    } finally {
      setAvatarSaving(false);
    }
  };

  const saveLocation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = storeName.trim();
    const nextCity = city.trim();
    const nextState = state.trim().toUpperCase();
    if (nextName.length < 2) return setLocationFeedback('Informe o nome da loja.');
    if (!nextCity) return setLocationFeedback('Informe a cidade.');
    if (!/^[A-Z]{2}$/.test(nextState)) return setLocationFeedback('Informe a UF com duas letras.');
    setLocationSaving(true);
    setLocationFeedback('');
    try {
      await onLocationChange({ name: nextName, city: nextCity, state: nextState });
      setStoreName(nextName);
      setCity(nextCity);
      setState(nextState);
      setLocationEditing(false);
      setLocationFeedback('Dados da loja atualizados.');
    } catch (error) {
      setLocationFeedback(error instanceof Error ? error.message : 'Não foi possível atualizar os dados da loja.');
    } finally {
      setLocationSaving(false);
    }
  };

  const cancelLocation = () => {
    setStoreName(data.business.name || '');
    setCity(data.business.city || '');
    setState(data.business.state || '');
    setLocationFeedback('');
    setLocationEditing(false);
  };

  const saveIntegration = async (event: React.FormEvent<HTMLFormElement>, channel: 'instagram' | 'whatsapp') => {
    event.preventDefault();
    let value = channel === 'instagram' ? instagram.trim() : whatsapp.trim();

    if (channel === 'instagram' && value) {
      value = value
        .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
        .replace(/^@/, '')
        .replace(/[/?#].*$/, '');
      if (!/^[a-zA-Z0-9._]{1,30}$/.test(value)) {
        setIntegrationFeedback((current) => ({
          ...current,
          instagram: 'Informe um usuário ou link válido do Instagram.'
        }));
        return;
      }
      value = `@${value}`;
    }

    if (channel === 'whatsapp' && value) {
      const digits = value.replace(/\D/g, '');
      if (!/^\+?[\d\s().-]+$/.test(value) || digits.length < 10 || digits.length > 15) {
        setIntegrationFeedback((current) => ({ ...current, whatsapp: 'Informe um número válido com DDD.' }));
        return;
      }
    }

    setIntegrationSaving(channel);
    setIntegrationFeedback((current) => ({ ...current, [channel]: '' }));
    try {
      await onIntegrationsChange({ [channel]: value });
      if (channel === 'instagram') setInstagram(value);
      else setWhatsapp(value);
      setIntegrationFeedback((current) => ({
        ...current,
        [channel]: channel === 'instagram' ? 'Instagram atualizado.' : 'WhatsApp atualizado.'
      }));
    } catch (error) {
      setIntegrationFeedback((current) => ({
        ...current,
        [channel]: error instanceof Error ? error.message : 'Não foi possível salvar.'
      }));
    } finally {
      setIntegrationSaving(null);
    }
  };

  return (
    <section className="account-settings">
      <div className="account-settings-nav">
        <button type="button" className="account-back" onClick={onBack}>
          ‹ Voltar ao painel
        </button>
        <div>
          <h1>Conta</h1>
          <p>Gerencie sua conta e seu delivery.</p>
        </div>
        <nav aria-label="Configurações da conta">
          <button type="button" className={section === 'profile' ? 'active' : ''} onClick={() => setSection('profile')}>
            <span>
              <Icon name="user" />
            </span>{' '}
            Perfil
          </button>
          <button
            type="button"
            className={section === 'security' ? 'active' : ''}
            onClick={() => setSection('security')}
          >
            <span>
              <Icon name="shield" />
            </span>{' '}
            Segurança
          </button>
          {canSeePlan && (
            <button
              type="button"
              className={section === 'billing' ? 'active' : ''}
              onClick={() => setSection('billing')}
            >
              <span>
                <Icon name="card" />
              </span>{' '}
              Plano e cobrança
            </button>
          )}
          {canManage && (
            <button
              type="button"
              className={section === 'integrations' ? 'active' : ''}
              onClick={() => setSection('integrations')}
            >
              <span>
                <Icon name="plug" />
              </span>{' '}
              Integrações
            </button>
          )}
          {canManage && (
            <button
              type="button"
              className={section === 'privacy' ? 'active' : ''}
              onClick={() => setSection('privacy')}
            >
              <span>
                <Icon name="database" />
              </span>{' '}
              Privacidade (LGPD)
            </button>
          )}
          {canSeePlan && (
            <button type="button" className={section === 'backup' ? 'active' : ''} onClick={() => setSection('backup')}>
              <span>
                <Icon name="database" />
              </span>{' '}
              Cópias de segurança
            </button>
          )}
        </nav>
      </div>

      <div className="account-settings-content">
        {section === 'profile' && (
          <div className="settings-page">
            <header>
              <h2>Detalhes do perfil</h2>
              <p>Informações da sua conta e do estabelecimento.</p>
            </header>
            <div className="settings-row profile-row">
              <span>Perfil</span>
              <div className="settings-value">
                <ProfileAvatar src={data.user.avatarUrl} initials={initials} large />
                <div>
                  <strong>{data.user.name}</strong>
                  <small>{avatarFeedback || data.business.name}</small>
                </div>
              </div>
              <div className="profile-photo-actions">
                <label className={`settings-photo-button${avatarSaving ? ' is-disabled' : ''}`}>
                  {avatarSaving ? 'Salvando…' : 'Alterar foto'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={avatarSaving}
                    onChange={changeAvatar}
                  />
                </label>
                {data.user.avatarUrl && (
                  <button type="button" disabled={avatarSaving} onClick={removeAvatar}>
                    Remover
                  </button>
                )}
              </div>
            </div>
            <div className="settings-row">
              <span>Endereço de e-mail</span>
              <div className="settings-value">
                <strong>{data.user.email}</strong>
                <small>Usado para entrar no Delivery das Quebradas</small>
              </div>
              <span className="settings-badge verified">Verificado</span>
            </div>
            <div className={`settings-row location-row${locationEditing ? ' is-editing' : ''}`}>
              <span>Dados da loja</span>
              {locationEditing ? (
                <form className="location-editor" onSubmit={saveLocation}>
                  <label className="location-name">
                    <span>Nome da loja</span>
                    <input
                      value={storeName}
                      maxLength={120}
                      autoFocus
                      onChange={(event) => {
                        setStoreName(event.target.value);
                        setLocationFeedback('');
                      }}
                    />
                  </label>
                  <label>
                    <span>Cidade</span>
                    <input
                      value={city}
                      maxLength={80}
                      onChange={(event) => {
                        setCity(event.target.value);
                        setLocationFeedback('');
                      }}
                    />
                  </label>
                  <label className="location-state">
                    <span>UF</span>
                    <input
                      value={state}
                      maxLength={2}
                      onChange={(event) => {
                        setState(event.target.value.toUpperCase());
                        setLocationFeedback('');
                      }}
                    />
                  </label>
                  <div className="location-actions">
                    <button type="submit" disabled={locationSaving}>
                      {locationSaving ? 'Salvando…' : 'Salvar'}
                    </button>
                    <button type="button" disabled={locationSaving} onClick={cancelLocation}>
                      Cancelar
                    </button>
                  </div>
                  {locationFeedback && (
                    <small className="location-feedback" role="alert">
                      {locationFeedback}
                    </small>
                  )}
                </form>
              ) : (
                <>
                  <div className="settings-value">
                    <strong>{data.business.name}</strong>
                    <small>
                      {locationFeedback ||
                        `${data.business.city || 'Cidade não informada'}${data.business.state ? `, ${data.business.state}` : ''}`}
                    </small>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocationFeedback('');
                        setLocationEditing(true);
                      }}
                    >
                      Atualizar
                    </button>
                  )}
                </>
              )}
            </div>
            {canManage && <StoreAddressRow />}
            <ContatosLoja
              canManage={canManage}
              onBusinessChange={(business) => {
                setWhatsapp(business.whatsapp || '');
                onBusinessChange?.(business);
              }}
            />
            <div className="settings-row">
              <span>Canais conectados</span>
              <div className="settings-value">
                <strong>{data.business.mainSalesChannel || 'Nenhum canal principal'}</strong>
                <small>
                  {data.business.secondarySalesChannels.length
                    ? data.business.secondarySalesChannels.join(', ')
                    : 'Sem canais secundários'}
                </small>
              </div>
              <span className="settings-badge">Delivery</span>
            </div>
          </div>
        )}
        {section === 'security' && (
          <div className="settings-page">
            <header>
              <h2>Segurança</h2>
              <p>Controle como sua conta acessa o sistema.</p>
            </header>
            <div className="settings-row">
              <span>Sessão atual</span>
              <div className="settings-value">
                <strong>Aplicativo Delivery das Quebradas</strong>
                <small>Sessão protegida por token autenticado</small>
              </div>
              <span className="settings-badge verified">Ativa</span>
            </div>
            <ChangePasswordRow />
            <TwoFactorRow />
            <PrivacyRows isOwner={canSeePlan} />
            {data.access.isAdmin && (
              <div className="settings-row">
                <span>Administração</span>
                <div className="settings-value">
                  <strong>Clientes e planos</strong>
                  <small>Ative planos, veja as contas e gere links de redefinição de senha.</small>
                </div>
                <Link className="settings-link" to="/admin">
                  Abrir
                </Link>
              </div>
            )}
          </div>
        )}
        {section === 'billing' && canSeePlan && (
          <div className="settings-page">
            <header>
              <h2>Plano e cobrança</h2>
              <p>Confira os recursos liberados para sua conta.</p>
            </header>
            <div className="settings-row">
              <span>Plano atual</span>
              <div className="settings-value">
                <strong>{planSituation.title}</strong>
                <small>{planSituation.detail}</small>
              </div>
              <Link className="settings-link" to="/planos">
                Ver planos
              </Link>
            </div>
            <div className="settings-row">
              <span>Ciclo atual</span>
              <div className="settings-value">
                <strong>
                  {/* O mês das IAs é o de Brasília: do dia 1º ao último dia (o fim é a meia-noite do mês seguinte). */}
                  {new Date(data.access.periodStart).toLocaleDateString('pt-BR', {
                    timeZone: 'America/Sao_Paulo'
                  })}{' '}
                  –{' '}
                  {new Date(Date.parse(data.access.periodEnd) - 1).toLocaleDateString('pt-BR', {
                    timeZone: 'America/Sao_Paulo'
                  })}
                </strong>
                <small>Período de utilização dos agentes</small>
              </div>
              <span className="settings-badge verified">Em dia</span>
            </div>
          </div>
        )}
        {section === 'integrations' && canManage && (
          <div className="settings-page">
            <header>
              <h2>Integrações</h2>
              <p>Canais e fontes de dados ligados ao diagnóstico.</p>
            </header>
            <div className="settings-row">
              <span>Meta e iFood</span>
              <div className="settings-value">
                <strong>Pixel, Conversions API e iFood</strong>
                <small>Ficam na tela Integrações, em Configurações.</small>
              </div>
              <Link className="settings-link" to="/dashboard?tela=integracoes">
                Abrir
              </Link>
            </div>
            <div className="settings-row">
              <span>Canal principal</span>
              <div className="settings-value">
                <strong>{data.business.mainSalesChannel || 'Ainda não conectado'}</strong>
                <small>Origem principal dos pedidos</small>
              </div>
              <span className="settings-badge verified">Configurado</span>
            </div>
            <form
              className="settings-row integration-channel-row"
              onSubmit={(event) => saveIntegration(event, 'instagram')}
            >
              <span>Instagram</span>
              <label className="integration-channel-field">
                <span>Usuário ou link do perfil</span>
                <input
                  value={instagram}
                  maxLength={160}
                  autoComplete="url"
                  placeholder="@seuperfil"
                  onChange={(event) => {
                    setInstagram(event.target.value);
                    setIntegrationFeedback((current) => ({ ...current, instagram: '' }));
                  }}
                />
              </label>
              <button type="submit" disabled={integrationSaving !== null}>
                {integrationSaving === 'instagram' ? 'Salvando…' : 'Salvar'}
              </button>
              {integrationFeedback.instagram && (
                <small className="integration-channel-feedback" role="status">
                  {integrationFeedback.instagram}
                </small>
              )}
            </form>
            {data.business.whatsappVerifiedAt ? (
              <div className="settings-row">
                <span>WhatsApp</span>
                <div className="settings-value">
                  <strong>{data.business.whatsapp}</strong>
                  <small>Confirmado por código. Para trocar, use "Trocar número" em Perfil.</small>
                </div>
                <button type="button" onClick={() => setSection('profile')}>
                  Ir para Perfil
                </button>
              </div>
            ) : (
              <form
                className="settings-row integration-channel-row"
                onSubmit={(event) => saveIntegration(event, 'whatsapp')}
              >
                <span>WhatsApp</span>
                <label className="integration-channel-field">
                  <span>Número com DDD</span>
                  <input
                    value={whatsapp}
                    maxLength={24}
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="(11) 99999-9999"
                    onChange={(event) => {
                      setWhatsapp(event.target.value);
                      setIntegrationFeedback((current) => ({ ...current, whatsapp: '' }));
                    }}
                  />
                </label>
                <button type="submit" disabled={integrationSaving !== null}>
                  {integrationSaving === 'whatsapp' ? 'Salvando…' : 'Salvar'}
                </button>
                {integrationFeedback.whatsapp && (
                  <small className="integration-channel-feedback" role="status">
                    {integrationFeedback.whatsapp}
                  </small>
                )}
              </form>
            )}
          </div>
        )}
        {section === 'privacy' && canManage && <RetentionSettings />}
        {section === 'backup' && canSeePlan && <BackupSettings />}
      </div>
    </section>
  );
}

/** Endereço da loja (ponto de partida das entregas): mostra o atual e leva para Áreas de entrega, onde ele muda. */
function StoreAddressRow() {
  const [address, setAddress] = useState<Awaited<ReturnType<typeof api.storeAddress>>['address'] | undefined>();
  useEffect(() => {
    let active = true;
    api
      .storeAddress()
      .then((result) => {
        if (active) setAddress(result.address);
      })
      .catch(() => {
        if (active) setAddress(null);
      });
    return () => {
      active = false;
    };
  }, []);
  const line = address
    ? [`${address.street}${address.number ? `, ${address.number}` : ''}`, address.neighborhood, address.city]
        .filter(Boolean)
        .join(' · ')
    : '';
  return (
    <div className="settings-row">
      <span>Endereço da loja</span>
      <div className="settings-value">
        <strong>{address === undefined ? 'Carregando…' : line || 'Não cadastrado'}</strong>
        <small>Ponto de partida das entregas: a taxa é calculada a partir dele.</small>
      </div>
      <Link className="settings-link" to="/dashboard?tela=areas-de-entrega&endereco=1">
        {address ? 'Alterar' : 'Cadastrar'}
      </Link>
    </div>
  );
}
