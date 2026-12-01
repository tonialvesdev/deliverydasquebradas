import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api/client';
import type { NoticeSettings } from '../../utils/avisos';
import { AUTO_REPLY_VARIABLES, composeAutoReply, type AutoReplySettings } from '../../utils/respostasAutomaticas';
import { LoadingRows } from '../ui';

type TextKey = Exclude<keyof AutoReplySettings, 'enabled' | 'custom'>;
const FIELDS: { key: TextKey; label: string; when: string }[] = [
  { key: 'welcome', label: 'Boas-vindas', when: 'Primeira mensagem do cliente (ou depois de 12 horas sem conversa).' },
  { key: 'closed', label: 'Loja fechada', when: 'Vai junto das boas-vindas quando a loja está fechada.' },
  { key: 'hours', label: 'Horário', when: 'Quando perguntam que horas abre, fecha, se está aberto…' },
  {
    key: 'delivery',
    label: 'Entrega e retirada',
    when: 'Quando perguntam só da retirada, ou sobre entrega se a loja ainda não tem áreas de entrega cadastradas.'
  },
  {
    key: 'deliveryArea',
    label: 'Pedir o CEP ou a localização',
    when: 'Quando perguntam sobre entrega ("vocês entregam?", "qual a taxa?", "entrega no Centro?") e a loja tem áreas de entrega cadastradas.'
  },
  {
    key: 'deliveryYes',
    label: 'Dentro da área',
    when: 'O CEP ou a localização do cliente está numa das suas áreas de entrega. {taxa} é a taxa da área.'
  },
  {
    key: 'deliveryNo',
    label: 'Fora da área',
    when: 'O CEP ou a localização do cliente fica fora das suas áreas de entrega.'
  },
  {
    key: 'deliveryNotFound',
    label: 'CEP não encontrado',
    when: 'O cliente mandou um CEP que não existe ou não foi encontrado.'
  },
  { key: 'payment', label: 'Pagamento', when: 'Quando perguntam se aceita Pix, cartão, dinheiro, troco…' },
  { key: 'address', label: 'Endereço', when: 'Quando perguntam onde fica a loja.' },
  {
    key: 'status',
    label: 'Situação do pedido',
    when: 'Quando perguntam "cadê meu pedido?", "já saiu?", "vai demorar?".'
  },
  {
    key: 'handoff',
    label: 'Falar com atendente',
    when: 'Quando pedem uma pessoa. O robô para nessa conversa por 12 horas.'
  },
  {
    key: 'fallback',
    label: 'Não entendeu',
    when: 'Vai uma vez quando nada foi reconhecido; depois ele espera a equipe.'
  }
];

/** Dados de exemplo do simulador. */
const EXEMPLO: Record<string, string> = {
  cliente: 'Ana',
  loja: 'Sua loja',
  link: 'https://deliverydasquebradas.maispedidoai.tech/pedido/sua-loja',
  horario: 'Seg a sex: 18:00 às 23:00; Sáb e dom: 18:00 às 00:00',
  situacao: 'Agora estamos abertos!',
  entrega: 'Entregamos: taxa a partir de R$ 5,00, cerca de 40 min.\nRetirada no local: cerca de 20 min.',
  pagamentos: 'Pix, cartão, dinheiro',
  endereco: 'Rua das Flores, 120 – Centro, Rio de Janeiro/RJ',
  pedido: 'Seu pedido #12 está em preparo. Acompanhe: https://deliverydasquebradas.maispedidoai.tech/pedido/status/…',
  taxa: 'R$ 6,00'
};
const STEPS_ON: (keyof NoticeSettings['steps'])[] = ['received', 'accepted', 'out_for_delivery', 'ready_for_pickup'];

/**
 * Respostas automáticas do WhatsApp SEM IA (grátis): a loja liga, escreve os textos e testa no simulador.
 * Junto, os avisos de etapa do pedido (aceito, saiu para entrega, pronto para retirada).
 */
export function AutoRepliesPanel({
  onBack,
  embedded = false,
  onOpenNoticesTab
}: {
  onBack: () => void;
  /** Dentro da tela Robô do WhatsApp (aba): sem o cabeçalho próprio. */
  embedded?: boolean;
  /** Na tela com abas, "Editar os textos dos avisos" troca de aba em vez de abrir outra tela. */
  onOpenNoticesTab?: () => void;
}) {
  const navigate = useNavigate();
  const onOpenNotices = () =>
    onOpenNoticesTab ? onOpenNoticesTab() : navigate({ pathname: '/dashboard', search: '?tela=avisos' });
  const [settings, setSettings] = useState<AutoReplySettings | null>(null);
  const [state, setState] = useState<{ whatsappConnected: boolean; aiActive: boolean } | null>(null);
  const [notices, setNotices] = useState<NoticeSettings['steps'] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [trial, setTrial] = useState('Oi, vocês entregam aqui? Aceita pix?');

  useEffect(() => {
    api
      .autoReplies()
      .then((result) => {
        setSettings(result.settings);
        setState(result);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    api
      .statusNotices()
      .then((result) => setNotices(result.steps))
      .catch(() => undefined);
  }, []);

  const change = (changes: Partial<AutoReplySettings>) => {
    setSettings((current) => current && { ...current, ...changes });
    setDirty(true);
    setMessage('');
  };

  const noticesOn = Boolean(notices && STEPS_ON.every((step) => notices[step].enabled));
  const toggleNotices = async (on: boolean) => {
    if (!notices) return;
    const next = { ...notices };
    for (const step of STEPS_ON) next[step] = { ...next[step], enabled: on };
    setNotices(next);
    try {
      const saved = await api.saveStatusNotices(next);
      setNotices(saved.steps);
      setMessage(on ? 'Avisos de etapa ligados.' : 'Avisos de etapa desligados.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar os avisos.');
    }
  };

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api.saveAutoReplies(settings);
      setSettings(saved.settings);
      setState(saved);
      setDirty(false);
      setMessage('Respostas automáticas salvas.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const simulated =
    settings &&
    composeAutoReply({
      settings,
      text: trial,
      firstContact: true,
      fallbackSent: false,
      open: true,
      data: EXEMPLO
    });

  return (
    <section className={`operations-module store-tool notices-panel auto-replies${embedded ? ' is-embedded' : ''}`}>
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Relacionamento</p>
          <h1>Respostas automáticas no WhatsApp</h1>
          <span>
            O cliente recebe resposta na hora, sem IA e sem custo: boas-vindas com o link do cardápio, horário, entrega,
            pagamento, endereço e a situação do pedido. Quando alguém da equipe escreve na conversa, ele para sozinho.
          </span>
        </header>
      )}

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!settings && !error && <LoadingRows label="Carregando…" />}

      {settings && state && (
        <>
          {!state.whatsappConnected && (
            <div className="stock-alert is-info">
              <strong>WhatsApp ainda não conectado</strong>
              <span>Conecte o número da loja na tela do WhatsApp para as respostas saírem.</span>
            </div>
          )}
          {state.aiActive && (
            <div className="stock-alert is-info">
              <strong>O atendente de IA está ligado</strong>
              <span>Enquanto ele estiver ligado, quem responde é a IA. Estas respostas ficam como reserva.</span>
            </div>
          )}

          <div className="notice-steps">
            <article className={`notice-step${settings.enabled ? ' is-on' : ''}`}>
              <header>
                <label className="notice-toggle">
                  <input
                    type="checkbox"
                    checked={settings.enabled}
                    onChange={(event) => change({ enabled: event.target.checked })}
                  />
                  <span>
                    <strong>Responder automaticamente no WhatsApp</strong>
                    <small>
                      Responde mensagens de clientes com os textos abaixo. Pausa sozinho por 12 horas quando a equipe
                      escreve ou quando o cliente pede um atendente.
                    </small>
                  </span>
                </label>
              </header>
            </article>
            <article className={`notice-step${noticesOn ? ' is-on' : ''}`}>
              <header>
                <label className="notice-toggle">
                  <input
                    type="checkbox"
                    checked={noticesOn}
                    disabled={!notices}
                    onChange={(event) => void toggleNotices(event.target.checked)}
                  />
                  <span>
                    <strong>Avisar o cliente quando o pedido mudar de etapa</strong>
                    <small>
                      "Seu pedido foi aceito e está em preparo", "saiu para entrega" e "está pronto para retirada".{' '}
                      <button type="button" className="auto-replies-link" onClick={onOpenNotices}>
                        Editar os textos dos avisos
                      </button>
                    </small>
                  </span>
                </label>
              </header>
            </article>
          </div>

          <div className="auto-replies-trial">
            <label className="notice-field">
              <span>Teste: escreva como se fosse o cliente</span>
              <input value={trial} maxLength={300} onChange={(event) => setTrial(event.target.value)} />
            </label>
            <p className="notice-preview" aria-label="Resposta do teste">
              <small>Resposta (primeira mensagem, com dados de exemplo)</small>
              {simulated ? simulated.text : 'Sem resposta: depois das boas-vindas, ele espera a equipe.'}
            </p>
          </div>

          <p className="auto-replies-vars">
            Dá para usar nos textos:{' '}
            {AUTO_REPLY_VARIABLES.map(([key, label]) => (
              <code key={key} title={label}>{`{${key}}`}</code>
            ))}
          </p>

          <div className="notice-steps">
            {FIELDS.map((field) => (
              <article key={field.key} className="notice-step">
                <label className="notice-field">
                  <span>
                    <strong>{field.label}</strong> · {field.when}
                  </span>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={settings[field.key]}
                    onChange={(event) => change({ [field.key]: event.target.value })}
                  />
                </label>
              </article>
            ))}
          </div>

          <h2 className="store-tool-subtitle">Perguntas da sua loja</h2>
          <p className="auto-replies-help">
            Palavras separadas por vírgula. Se a mensagem do cliente tiver uma delas, vai a resposta. Ex.:
            "estacionamento, vaga" → "Temos estacionamento gratuito em frente à loja."
          </p>
          <div className="notice-steps">
            {settings.custom.map((item, index) => (
              <article key={index} className="notice-step auto-replies-custom">
                <label className="notice-field">
                  <span>Palavras</span>
                  <input
                    value={item.keywords}
                    maxLength={200}
                    onChange={(event) =>
                      change({
                        custom: settings.custom.map((entry, position) =>
                          position === index ? { ...entry, keywords: event.target.value } : entry
                        )
                      })
                    }
                  />
                </label>
                <label className="notice-field">
                  <span>Resposta</span>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={item.reply}
                    onChange={(event) =>
                      change({
                        custom: settings.custom.map((entry, position) =>
                          position === index ? { ...entry, reply: event.target.value } : entry
                        )
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="auto-replies-remove"
                  onClick={() => change({ custom: settings.custom.filter((_, position) => position !== index) })}
                >
                  Tirar
                </button>
              </article>
            ))}
            {settings.custom.length < 15 && (
              <button
                type="button"
                className="auto-replies-add"
                onClick={() => change({ custom: [...settings.custom, { keywords: '', reply: '' }] })}
              >
                + Adicionar pergunta
              </button>
            )}
          </div>

          <div className="store-tool-toolbar">
            <button type="button" className="store-tool-primary" disabled={busy || !dirty} onClick={() => void save()}>
              {busy ? 'Salvando…' : 'Salvar respostas'}
            </button>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
