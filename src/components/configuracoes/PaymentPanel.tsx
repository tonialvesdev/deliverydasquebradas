import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../services/api/client';
import type { StorePix } from '../../types';
import { normalizePixKey, pixPayload } from '../../utils/pix';
import { LoadingRows } from '../ui';
import { AcceptedPaymentsForm } from './AcceptedPaymentsForm';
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
      // A loja só cadastra a chave: com ela preenchida, o Pix online vale assim que for liberado no sistema.
      const next = { ...pix, enabled: Boolean(normalizePixKey(pix.key)) };
      const saved = await api.saveStorefrontSettings({ pix: next });
      setPix(saved.pix ?? next);
      setMessage(
        next.enabled
          ? 'Chave Pix salva. Quando o Pix online for liberado, o cliente recebe o QR Code com o valor do pedido.'
          : 'Configuração salva, sem chave Pix.'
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
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Recebimentos</p>
        <h1>Pagamentos (Pix e maquininha)</h1>
        <span>
          Cadastre a chave Pix da loja. Com o Pix online, o cliente recebe o QR Code com o valor exato do pedido e o
          pagamento é confirmado sozinho.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      <div className="stock-alert is-info">
        <strong>Pix online em breve</strong>
        <span>
          O Pix online depende do gateway de pagamentos do Delivery das Quebradas, que está sendo preparado. Cadastre sua chave
          agora: quando ele for liberado, o Pix aparece no cardápio sozinho. Até lá, o cliente que escolhe Pix paga na
          entrega ou na retirada.
        </span>
      </div>
      <AcceptedPaymentsForm />
      {!pix && !error && <LoadingRows />}
      {pix && (
        <div className="payment-layout">
          <div className="store-tool-form">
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
      <PaymentGatewayPanel />
    </section>
  );
}
