import { useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import type { WhatsAppStatus, WhatsAppWebState } from '../../types';

export type MetodoWeb = 'qr' | 'numero';

const EM_ANDAMENTO: WhatsAppWebState['status'][] = ['iniciando', 'qr', 'codigo'];

/** Passos no celular, iguais aos do WhatsApp Web. */
function PassosNoCelular({ metodo }: { metodo: MetodoWeb }) {
  return (
    <ol className="wa-web-passos">
      <li>Abra o WhatsApp no celular da loja.</li>
      <li>
        Toque em <b>Mais opções</b> (⋮) no Android ou em <b>Configurações</b> no iPhone.
      </li>
      <li>
        Toque em <b>Aparelhos conectados</b> e depois em <b>Conectar aparelho</b>.
      </li>
      {metodo === 'qr' ? (
        <li>Aponte a câmera do celular para o QR Code desta tela.</li>
      ) : (
        <li>
          Toque em <b>Conectar com número de telefone</b> e digite o código que aparece aqui.
        </li>
      )}
    </ol>
  );
}

/**
 * Conexão pelo jeito do WhatsApp Web: QR Code ou código de 8 letras para digitar no celular. O estado
 * (QR, código, conectado) vem do servidor; a tela pai consulta o status enquanto a conexão está em andamento.
 */
export function WhatsAppWebConnect({
  metodo,
  status,
  onStatus
}: {
  metodo: MetodoWeb;
  status: WhatsAppStatus;
  onStatus: (status: WhatsAppStatus) => void;
}) {
  const [telefone, setTelefone] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const web = status.web;
  // O estado do servidor só vale para esta aba se foi aberto pelo mesmo método.
  const desteMetodo = web?.metodo === metodo || !web?.metodo;
  const andamento = web && desteMetodo && EM_ANDAMENTO.includes(web.status) ? web.status : null;

  async function comecar(event?: FormEvent) {
    event?.preventDefault();
    setEnviando(true);
    setErro('');
    try {
      onStatus(await api.startWhatsAppWeb(metodo, metodo === 'numero' ? telefone : undefined));
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível iniciar a conexão.');
    } finally {
      setEnviando(false);
    }
  }

  const aviso =
    web && desteMetodo && (web.status === 'expirado' || web.status === 'erro' || web.status === 'desconectado')
      ? web.mensagem
      : '';

  return (
    <div className="wa-web">
      <div className="wa-web-texto">
        <h2>{metodo === 'qr' ? 'Conecte lendo o QR Code' : 'Conecte pelo número do celular'}</h2>
        <p>
          {metodo === 'qr'
            ? 'Igual ao WhatsApp Web: o Delivery das Quebradas vira um aparelho conectado ao WhatsApp da loja.'
            : 'Sem câmera: o WhatsApp mostra um campo para digitar um código de 8 letras.'}
        </p>
        <PassosNoCelular metodo={metodo} />
        <p className="wa-web-diferenca">
          <b>Já usa o WhatsApp na aba de cima do app?</b> Aquela aba é só para você conversar. O robô, os avisos
          ao responsável e os códigos de login usam esta conexão: conecte aqui também, no mesmo celular. O WhatsApp aceita até 4
          aparelhos conectados ao mesmo tempo.
        </p>
        <p className="wa-web-risco">
          <b>Conexão não oficial.</b> O WhatsApp pode bloquear números que enviam muitas mensagens por aqui. As
          mensagens saem uma de cada vez; para alto volume, prefira a API oficial da Meta.
        </p>
      </div>

      <div className="wa-web-caixa" aria-live="polite">
        {metodo === 'qr' ? (
          andamento === 'qr' && web?.qr ? (
            <>
              <img className="wa-web-qr" src={web.qr} alt="QR Code para conectar o WhatsApp" width={264} height={264} />
              <small>O QR Code muda sozinho a cada poucos segundos.</small>
            </>
          ) : andamento === 'iniciando' ? (
            <div className="wa-web-espera">Gerando o QR Code…</div>
          ) : (
            <>
              <div className="wa-web-espera">
                {aviso || 'Clique para gerar o QR Code e leia com o celular da loja.'}
              </div>
              <button type="button" className="button" onClick={() => void comecar()} disabled={enviando}>
                {enviando ? 'Gerando…' : web?.status === 'expirado' ? 'Gerar novo QR Code' : 'Gerar QR Code'}
              </button>
            </>
          )
        ) : andamento === 'codigo' && web?.codigo ? (
          <>
            <span className="wa-web-rotulo">Digite no celular</span>
            <strong className="wa-web-codigo">{web.codigo}</strong>
            <small>
              Para o número {web.telefone ? `+${web.telefone}` : 'informado'}. O código vale por poucos minutos.
            </small>
            <button type="button" className="button secondary" onClick={() => void comecar()} disabled={enviando}>
              Gerar outro código
            </button>
          </>
        ) : andamento === 'iniciando' || (andamento === 'qr' && metodo === 'numero') ? (
          <div className="wa-web-espera">Pedindo o código ao WhatsApp…</div>
        ) : (
          <form className="wa-web-numero" onSubmit={comecar}>
            {aviso && <div className="wa-web-espera">{aviso}</div>}
            <label>
              <span>Número do WhatsApp da loja</span>
              <input
                value={telefone}
                onChange={(event) => setTelefone(event.target.value)}
                inputMode="tel"
                autoComplete="tel"
                placeholder="+55 21 99999-9999"
                required
              />
            </label>
            <small>Com DDI (55 no Brasil) e DDD.</small>
            <button className="button" disabled={enviando}>
              {enviando ? 'Pedindo…' : 'Gerar código'}
            </button>
          </form>
        )}
        {erro && (
          <p className="error" role="alert">
            {erro}
          </p>
        )}
      </div>
    </div>
  );
}
