import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import './conversa-rede.css';

/**
 * Conversa de uma entrega da rede (entregador, cliente, loja ou atendimento). A mesma peça nas quatro telas: quem
 * usa só diz como carregar e enviar; ela atualiza sozinha enquanto estiver aberta.
 */

export type MensagemDaConversa = { id: string; autor: string; autorNome: string; texto: string; em: string };
export type ConversaCarregada = {
  canal: string;
  aberta: boolean;
  resolvida?: boolean;
  naoLidas: number;
  mensagens: MensagemDaConversa[];
};

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Busca a conversa agora e a cada `intervalo` ms enquanto `ligado`. */
export function useConversa<T>(carregar: () => Promise<T>, ligado = true, intervalo = 4000) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const atual = useRef(carregar);
  atual.current = carregar;
  const recarregar = useCallback(async () => {
    try {
      setDados(await atual.current());
      setErro('');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar a conversa.');
    }
  }, []);
  useEffect(() => {
    if (!ligado) return;
    void recarregar();
    const id = window.setInterval(() => void recarregar(), intervalo);
    return () => window.clearInterval(id);
  }, [ligado, intervalo, recarregar]);
  return { dados, erro, recarregar };
}

export function ConversaRede({
  conversa,
  meuPapel,
  aoEnviar,
  rapidas = [],
  vazio = 'Nenhuma mensagem ainda.',
  fechada = 'Esta conversa foi encerrada.',
  cabecalho
}: {
  conversa: ConversaCarregada | null;
  meuPapel: string;
  aoEnviar: (texto: string) => Promise<void>;
  rapidas?: string[];
  vazio?: string;
  fechada?: string;
  cabecalho?: React.ReactNode;
}) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const fim = useRef<HTMLDivElement>(null);
  const quantas = conversa?.mensagens.length ?? 0;
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
  }, [quantas]);
  const enviar = async (mensagem: string) => {
    const limpo = mensagem.trim();
    if (!limpo || enviando) return;
    setEnviando(true);
    setErro('');
    try {
      await aoEnviar(limpo);
      setTexto('');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível enviar.');
    } finally {
      setEnviando(false);
    }
  };
  const aoSubmeter = (evento: FormEvent) => {
    evento.preventDefault();
    void enviar(texto);
  };
  return (
    <div className="cvr">
      {cabecalho}
      <div className="cvr-mensagens" aria-live="polite">
        {!conversa ? (
          <p className="cvr-aviso">Carregando…</p>
        ) : conversa.mensagens.length === 0 ? (
          <p className="cvr-aviso">{vazio}</p>
        ) : (
          conversa.mensagens.map((mensagem) => (
            <div key={mensagem.id} className={`cvr-msg ${mensagem.autor === meuPapel ? 'is-minha' : ''}`}>
              {mensagem.autor !== meuPapel && <b>{mensagem.autorNome}</b>}
              <span>{mensagem.texto}</span>
              <small>{hora(mensagem.em)}</small>
            </div>
          ))
        )}
        <div ref={fim} />
      </div>
      {conversa && !conversa.aberta ? (
        <p className="cvr-fechada">{conversa.resolvida ? 'O atendimento encerrou esta conversa.' : fechada}</p>
      ) : (
        <>
          {rapidas.length > 0 && (
            <div className="cvr-rapidas">
              {rapidas.map((item) => (
                <button key={item} type="button" onClick={() => void enviar(item)} disabled={enviando}>
                  {item}
                </button>
              ))}
            </div>
          )}
          <form className="cvr-digitar" onSubmit={aoSubmeter}>
            <input
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="Escreva uma mensagem"
              maxLength={1000}
              aria-label="Mensagem"
            />
            <button type="submit" disabled={enviando || !texto.trim()} aria-label="Enviar">
              ➤
            </button>
          </form>
        </>
      )}
      {erro && (
        <p className="cvr-erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
