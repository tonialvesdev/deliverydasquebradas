import { useEffect, useRef, useState } from 'react';
import type { AgentAccess } from '../../types';
import { api } from '../../services/api/client';
import { IMAGE_ENGINE_LABEL, IMAGE_FORMATS, type ImageEngine, type ImageFormat } from '../../utils/agentesIA';
import { AGENT_CHAT_PROFILES, AGENT_WORKSPACES } from './agents';
import { AgentAvatar } from './Avatars';
import { LiaVideoStudio } from './LiaVideoStudio';
import { Icon } from '../../components/Icon';

type AgentStatus = Awaited<ReturnType<typeof api.aiAgents>>;
type Message = { id: number; role: 'agent' | 'user'; text: string; error?: boolean };

/** A Lia termina a sugestão com "Prompt para gerar a imagem: …": o estúdio já abre com ele. */
const promptFrom = (text: string) =>
  text
    .split(/Prompt para gerar a imagem:\s*/i)[1]
    ?.trim()
    .slice(0, 1500) ?? '';

/** Estúdio de imagem da Lia: GPT Image para arte com texto, FLUX para foto realista. */
function ImageStudio({ images, suggestion }: { images: AgentStatus['images']; suggestion: string }) {
  const [prompt, setPrompt] = useState('');
  const [engine, setEngine] = useState<ImageEngine>(images.gpt || !images.flux ? 'gpt' : 'flux');
  const [format, setFormat] = useState<ImageFormat>('square');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [image, setImage] = useState('');

  useEffect(() => {
    if (suggestion) setPrompt(suggestion);
  }, [suggestion]);

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      setImage((await api.liaImage({ prompt, engine, format })).dataUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível gerar a imagem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="agent-image-studio" aria-label="Gerar imagem">
      <strong>Gerar imagem</strong>
      <textarea
        rows={3}
        maxLength={1500}
        value={prompt}
        placeholder="Ex.: pizza calabresa em tábua de madeira, luz natural, fundo escuro, texto “R$ 49,90” no canto"
        onChange={(event) => setPrompt(event.target.value)}
        aria-label="Descrição da imagem"
      />
      <div className="agent-image-options">
        {(Object.keys(IMAGE_ENGINE_LABEL) as ImageEngine[]).map((item) => (
          <label key={item} className={engine === item ? 'active' : ''}>
            <input type="radio" name="engine" checked={engine === item} onChange={() => setEngine(item)} />
            {IMAGE_ENGINE_LABEL[item]}
            {!images[item] && <small> · não configurado</small>}
          </label>
        ))}
        <select value={format} onChange={(event) => setFormat(event.target.value as ImageFormat)} aria-label="Formato">
          {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((item) => (
            <option key={item} value={item}>
              {IMAGE_FORMATS[item].label}
            </option>
          ))}
        </select>
      </div>
      <button type="button" disabled={busy || prompt.trim().length < 10} onClick={() => void generate()}>
        {busy ? 'Gerando… pode levar até 1 minuto' : 'Gerar imagem'}
      </button>
      {error && (
        <p className="agent-image-error" role="alert">
          {error}
        </p>
      )}
      {image && (
        <figure>
          <img src={image} alt="Imagem gerada pela Lia" />
          <a href={image} download={`lia-${Date.now()}.jpg`}>
            Baixar imagem
          </a>
        </figure>
      )}
    </section>
  );
}

export function AgentChat({
  agent,
  businessName,
  onBack
}: {
  agent: AgentAccess;
  businessName: string;
  onBack: () => void;
}) {
  const profile = AGENT_CHAT_PROFILES[agent.id];
  const workspace = AGENT_WORKSPACES[agent.id] || { title: agent.name, metrics: [], panelTitle: 'Visão do período' };
  const firstName = agent.name.split(/\s+—\s+/)[0];
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    { id: 1, role: 'agent', text: profile?.welcome || agent.description }
  ]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .aiAgents()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const ai = status?.agents.find((item) => item.id === agent.id);
  const live = Boolean(ai?.live && ai.ready);
  const statusText = !ai?.live
    ? 'Em desenvolvimento'
    : ai.ready
      ? `${ai.providerLabel} · ${ai.model}`
      : `${ai.providerLabel} não configurado`;
  const lastLiaReply =
    [...messages].reverse().find((message) => message.role === 'agent' && !message.error)?.text ?? '';

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const id = Date.now();
    const next: Message[] = [...messages, { id, role: 'user', text }];
    setMessages(next);
    setDraft('');
    if (!live) {
      setMessages([
        ...next,
        {
          id: id + 1,
          role: 'agent',
          text: profile?.pending || 'Este agente ainda precisa de uma API de IA para responder.'
        }
      ]);
      return;
    }
    setBusy(true);
    try {
      const result = await api.agentChat(
        agent.id,
        next.filter((message) => !message.error).map(({ role, text: content }) => ({ role, text: content }))
      );
      setMessages((current) => [...current, { id: id + 1, role: 'agent', text: result.reply }]);
    } catch (reason) {
      setMessages((current) => [
        ...current,
        {
          id: id + 1,
          role: 'agent',
          error: true,
          text: reason instanceof Error ? reason.message : 'Não foi possível responder agora. Tente de novo.'
        }
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="agent-chat">
      <header className="agent-chat-header">
        <button type="button" className="agent-chat-back" onClick={onBack}>
          ‹ Equipe de IA
        </button>
        <div className="agent-chat-identity">
          <AgentAvatar id={agent.id} large />
          <div>
            <h1>{agent.name}</h1>
            <p>{agent.description}</p>
          </div>
        </div>
        <span className={`agent-api-status${live ? ' is-ready' : ''}`}>
          <i /> {statusText}
        </span>
      </header>
      <div className="agent-chat-body">
        <section className="agent-workspace" aria-label={`Painel de ${agent.name}`}>
          <header>
            <div>
              <strong>{workspace.title}</strong>
              <small>{agent.description}</small>
            </div>
            <span>
              <i /> Atualizado agora
            </span>
          </header>
          <div className="agent-workspace-metrics">
            {workspace.metrics.map((metric) => (
              <article key={metric.label}>
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
              </article>
            ))}
          </div>
          {agent.id === 'lia' && status ? (
            <>
              <ImageStudio images={status.images} suggestion={promptFrom(lastLiaReply)} />
              <LiaVideoStudio businessName={businessName} />
            </>
          ) : (
            <div className="agent-workspace-chart">
              <strong>{workspace.panelTitle}</strong>
              <div aria-hidden="true">
                {Array.from({ length: 12 }, (_, index) => (
                  <i key={index} />
                ))}
              </div>
            </div>
          )}
        </section>
        <section className="agent-conversation" aria-label={`Conversa com ${agent.name}`}>
          <header>
            <div>
              <AgentAvatar id={agent.id} />
              <span>
                <strong>Conversa com {firstName}</strong>
                <small>Assistente de {agent.name.split(/\s+—\s+/)[1]?.toLowerCase() || 'negócios'}</small>
              </span>
            </div>
            <i aria-label={live ? 'Conectado' : 'Aguardando integração'} />
          </header>
          <div className="agent-chat-messages" aria-live="polite" ref={listRef}>
            {messages.map((message) => (
              <article key={message.id} className={`${message.role}${message.error ? ' is-error' : ''}`}>
                <span>{message.role === 'agent' ? firstName : 'Você'}</span>
                <p>{message.text}</p>
              </article>
            ))}
            {busy && (
              <article className="agent is-thinking">
                <span>{firstName}</span>
                <p>Pensando…</p>
              </article>
            )}
          </div>
          <aside className="agent-chat-context">
            <strong>Experimente perguntar</strong>
            <div>
              {profile?.suggestions.map((suggestion) => (
                <button type="button" key={suggestion} onClick={() => setDraft(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
            <p>
              {!ai?.live
                ? 'Este agente ainda está em desenvolvimento.'
                : !ai.ready
                  ? `As respostas começam quando a chave de ${ai.providerLabel} for configurada no servidor.`
                  : ai.aggregateOnly
                    ? `Respostas por ${ai.providerLabel}, que processa os dados fora do Brasil: o agente recebe só números da loja. Não cole nome ou telefone de clientes.`
                    : `Respostas por ${ai.providerLabel}, com os números atuais da loja (sem dados pessoais de clientes).`}
            </p>
          </aside>
        </section>
      </div>
      <form className="agent-chat-composer" onSubmit={(event) => void send(event)}>
        <span className="agent-composer-icon" aria-hidden="true">
          <Icon name="sparkles" />
        </span>
        <textarea
          value={draft}
          maxLength={1200}
          placeholder={`Converse com ${firstName}…`}
          aria-label={`Mensagem para ${firstName}`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" disabled={!draft.trim() || busy}>
          {busy ? 'Enviando…' : 'Enviar'}
        </button>
      </form>
    </section>
  );
}
