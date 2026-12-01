import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { MensagemChat } from '../../utils/chatPedido';
import './chat.css';

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/**
 * Conversa do pedido entre a loja e o cliente. Usada nos dois lados: `lado` é quem está escrevendo nesta tela.
 * Busca mensagens novas a cada 5 segundos enquanto está aberta.
 */
export function ChatPedido({
  lado,
  titulo,
  vazio,
  carregar,
  enviar,
  fechado = false,
  respostas = []
}: {
  lado: MensagemChat['from'];
  titulo: string;
  vazio: string;
  carregar: () => Promise<MensagemChat[]>;
  enviar: (texto: string) => Promise<MensagemChat>;
  fechado?: boolean;
  /** Respostas prontas: tocar preenche a caixa de texto (nada sai sem a equipe enviar). */
  respostas?: string[];
}) {
  const [mensagens, setMensagens] = useState<MensagemChat[] | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const lista = useRef<HTMLOListElement | null>(null);

  const atualizar = useCallback(async () => {
    try {
      setMensagens(await carregar());
      setErro('');
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar a conversa.');
    }
  }, [carregar]);

  useEffect(() => {
    void atualizar();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void atualizar();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [atualizar]);

  // Mensagem nova: rola para o fim.
  const total = mensagens?.length ?? 0;
  useEffect(() => {
    const el = lista.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [total]);

  const mandar = async (event: FormEvent) => {
    event.preventDefault();
    const conteudo = texto.trim();
    if (!conteudo || enviando) return;
    setEnviando(true);
    setErro('');
    try {
      const nova = await enviar(conteudo);
      setMensagens((atuais) => [...(atuais ?? []), nova]);
      setTexto('');
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'A mensagem não foi enviada.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="chat-pedido" aria-label={titulo}>
      <h2>{titulo}</h2>
      <ol ref={lista} className="chat-mensagens" aria-live="polite">
        {mensagens === null ? (
          <li className="chat-aviso">Carregando…</li>
        ) : mensagens.length === 0 ? (
          <li className="chat-aviso">{vazio}</li>
        ) : (
          mensagens.map((mensagem) => (
            <li key={mensagem.id} className={`chat-bolha ${mensagem.from === lado ? 'is-minha' : 'is-outra'}`}>
              <p>{mensagem.text}</p>
              <small>
                {mensagem.from === 'loja' ? 'Loja' : 'Cliente'} · {hora(mensagem.createdAt)}
                {mensagem.from === lado && mensagem.readAt ? ' · visto' : ''}
              </small>
            </li>
          ))
        )}
      </ol>
      {erro && (
        <p className="chat-erro" role="alert">
          {erro}
        </p>
      )}
      {fechado ? (
        <p className="chat-aviso">Este pedido foi cancelado: a conversa está encerrada.</p>
      ) : (
        <>
          {respostas.length > 0 && (
            <div className="chat-respostas" aria-label="Respostas prontas">
              {respostas.map((resposta) => (
                <button key={resposta} type="button" onClick={() => setTexto(resposta)} title="Preenche a mensagem">
                  {resposta}
                </button>
              ))}
            </div>
          )}
          <form className="chat-form" onSubmit={mandar}>
            <textarea
              value={texto}
              onChange={(event) => setTexto(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void mandar(event);
                }
              }}
              maxLength={600}
              rows={2}
              placeholder="Escreva sua mensagem"
              aria-label="Mensagem"
            />
            <button type="submit" disabled={enviando || !texto.trim()}>
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
