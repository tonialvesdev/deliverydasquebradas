import { useState } from 'react';
import type { AgentAccess } from '../../types';
import { AGENT_CHAT_PROFILES, AGENT_WORKSPACES } from './agents';
import { AgentAvatar } from './Avatars';
import { Icon } from '../../components/Icon';

export function AgentChat({ agent, onBack }: { agent: AgentAccess; onBack: () => void }) {
  const profile = AGENT_CHAT_PROFILES[agent.id];
  const workspace = AGENT_WORKSPACES[agent.id] || { title: agent.name, metrics: [], panelTitle: 'Visão do período' };
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<{ id: number; role: 'agent' | 'user'; text: string }[]>([
    { id: 1, role: 'agent', text: profile?.welcome || agent.description }
  ]);

  const send = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const id = Date.now();
    setMessages((current) => [
      ...current,
      { id, role: 'user', text },
      {
        id: id + 1,
        role: 'agent',
        text: profile?.pending || 'Este agente ainda precisa de uma API de IA para responder.'
      }
    ]);
    setDraft('');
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
        <span className="agent-api-status">
          <i /> API não configurada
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
          <div className="agent-workspace-chart">
            <strong>{workspace.panelTitle}</strong>
            <div aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
          </div>
        </section>
        <section className="agent-conversation" aria-label={`Conversa com ${agent.name}`}>
          <header>
            <div>
              <AgentAvatar id={agent.id} />
              <span>
                <strong>Conversa com {agent.name.split(/\s+—\s+/)[0]}</strong>
                <small>Assistente de {agent.name.split(/\s+—\s+/)[1]?.toLowerCase() || 'negócios'}</small>
              </span>
            </div>
            <i aria-label="Aguardando integração" />
          </header>
          <div className="agent-chat-messages" aria-live="polite">
            {messages.map((message) => (
              <article key={message.id} className={message.role}>
                <span>{message.role === 'agent' ? agent.name.split(/\s+—\s+/)[0] : 'Você'}</span>
                <p>{message.text}</p>
              </article>
            ))}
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
            <p>As respostas reais serão ativadas quando uma API de IA for conectada ao servidor.</p>
          </aside>
        </section>
      </div>
      <form className="agent-chat-composer" onSubmit={send}>
        <span className="agent-composer-icon" aria-hidden="true">
          <Icon name="sparkles" />
        </span>
        <textarea
          value={draft}
          maxLength={1200}
          placeholder={`Converse com ${agent.name.split(/\s+—\s+/)[0]}…`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button type="submit" disabled={!draft.trim()}>
          Enviar
        </button>
      </form>
    </section>
  );
}
