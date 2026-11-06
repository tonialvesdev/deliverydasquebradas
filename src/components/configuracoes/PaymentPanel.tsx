import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../services/api/client';
import type { StorePix } from '../../types';
import { normalizePixKey, pixPayload } from '../../utils/pix';
import { LoadingRows } from '../ui';
import { PaymentGatewayPanel } from './PaymentGatewayPanel';

const EMPTY: StorePix = { enabled: false, key: '', keyType: 'random', receiverName: '', city: '' };
const KEY_LABEL: Record<StorePix['keyType'], string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'e-mail',
  phone: 'celular',
  random: 'chave aleatória'
};

/** Pagamento online: Pix com QR Code e copia e cola no cardápio digital. */
export function PaymentPanel({ onBack }: { onBack: () => void }) {
  const [pix, setPix] = useState<StorePix | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => setPix(settings.pix ?? EMPTY))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  const key = pix ? normalizePixKey(pix.key) : null;
  // QR de teste, sem valor: o lojista lê no próprio celular para conferir se cai na conta certa.
  useEffect(() => {
    if (!pix || !key || pix.receiverName.trim().length < 2 || pix.city.trim().length < 2) {
      setPreview('');
      return;
    }
    let active = true;
    QRCode.toDataURL(pixPayload({ key: key.key, name: pix.receiverName, city: pix.city, txid: 'TESTE' }), {
      margin: 1,
      width: 220
    })
      .then((url) => {
        if (active) setPreview(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pix?.key, pix?.receiverName, pix?.city]);

  const change = (changes: Partial<StorePix>) => {
    setPix((current) => current && { ...current, ...changes });
    setMessage('');
    setError('');
  };

  const save = async () => {
    if (!pix) return;
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveStorefrontSettings({ pix });
      setPix(saved.pix ?? pix);
      setMessage(
        pix.enabled
          ? 'Pix ativo. Quem escolher Pix no cardápio recebe o QR Code e o copia e cola com o valor do pedido.'
          : 'Configuração salva. O Pix no cardápio está desligado.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="operations-module store-tool payment-panel"
      style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Recebimentos</p>
        <h1>Pagamentos (Pix e maquininha)</h1>
        <span>
          O cliente que escolhe Pix recebe, logo depois do pedido, o QR Code e o "copia e cola" com o valor exato e o
          número do pedido. Você confere no app do banco e confirma no PDV.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!pix && !error && <LoadingRows />}
      {pix && (
        <div className="payment-layout">
          <div className="store-tool-form">
            <div className="store-tool-checks">
              <label>
                <input
                  type="checkbox"
                  checked={pix.enabled}
                  onChange={(event) => change({ enabled: event.target.checked })}
                />{' '}
                Mostrar o Pix no cardápio digital
              </label>
            </div>
            <div className="store-tool-grid">
              <label>
                <span>Chave Pix</span>
                <input
                  value={pix.key}
                  onChange={(event) => change({ key: event.target.value })}
                  placeholder="CPF, CNPJ, e-mail, celular ou chave aleatória"
                  maxLength={120}
                />
              </label>
              <label>
                <span>Nome de quem recebe</span>
                <input
                  value={pix.receiverName}
                  onChange={(event) => change({ receiverName: event.target.value })}
                  maxLength={25}
                  placeholder="Como aparece no banco"
                />
              </label>
              <label>
                <span>Cidade</span>
                <input
                  value={pix.city}
                  onChange={(event) => change({ city: event.target.value })}
                  maxLength={15}
                  placeholder="Ex.: Rio de Janeiro"
                />
              </label>
            </div>
            <p className="store-tool-hint">
              {pix.key
                ? key
                  ? `Chave reconhecida: ${KEY_LABEL[key.type]} (${key.key}).`
                  : 'Chave não reconhecida. Confira o formato.'
                : 'Use a mesma chave cadastrada no seu banco.'}{' '}
              O nome tem até 25 letras e a cidade até 15, sem acento: é como o app do banco mostra para o cliente.
            </p>
            <div className="store-tool-actions">
              <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>
          <aside className="payment-preview">
            <strong>Teste no seu celular</strong>
            {preview ? (
              <img src={preview} alt="QR Code Pix de teste" />
            ) : (
              <div className="payment-preview-empty">Preencha a chave, o nome e a cidade para ver o QR de teste.</div>
            )}
            <small>
              Abra o app do banco, leia o QR e confira se o nome e a conta estão certos. Este QR de teste vem sem valor;
              no pedido real o valor já vem preenchido.
            </small>
          </aside>
        </div>
      )}
      <p className="store-tool-hint">
        Sem um banco ou gateway integrado, o banco não avisa o sistema quando o Pix cai: o cliente toca em "Já paguei" e
        você confirma no PDV depois de conferir no extrato. Para a confirmação automática, conecte um gateway abaixo.
      </p>
      <PaymentGatewayPanel />
    </section>
  );
}
