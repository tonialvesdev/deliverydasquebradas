import { useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';

/** Endereço público do sistema para a mensagem ao cliente (o do build ou o desta página). */
const enderecoSistema = () =>
  (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.replace(/\/$/, '') || window.location.origin;

/** Mensagem pronta para o consultor mandar ao cliente pelo WhatsApp. */
export function mensagemDeAcesso(nome: string, email: string, senha: string, endereco: string) {
  const primeiroNome = nome.trim().split(/\s+/)[0] || nome;
  return [
    `Olá, ${primeiroNome}! Seu acesso ao Delivery das Quebradas está pronto.`,
    '',
    `E-mail: ${email}`,
    `Senha provisória: ${senha}`,
    '',
    `Baixe o sistema no computador da loja: ${endereco}/download`,
    'Depois de entrar, troque a senha pela sua em Conta → Minha conta.'
  ].join('\n');
}

type Criada = { nome: string; email: string; senha: string };

/**
 * Consultor cria a conta do cliente. A senha é gerada pelo servidor e aparece só aqui, uma vez,
 * com a mensagem pronta para copiar ou mandar pelo WhatsApp.
 */
export function NovaContaCliente({ onCriada }: { onCriada: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [criada, setCriada] = useState<Criada | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formulario = event.currentTarget;
    const dados = new FormData(formulario);
    setEnviando(true);
    setErro('');
    try {
      const resposta = await api.adminCreateUser({
        name: String(dados.get('name') ?? ''),
        email: String(dados.get('email') ?? ''),
        businessName: String(dados.get('businessName') ?? '')
      });
      setCriada({ nome: resposta.user.name, email: resposta.user.email, senha: resposta.password });
      setCopiado(false);
      formulario.reset();
      onCriada();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível criar a conta.');
    } finally {
      setEnviando(false);
    }
  }

  const mensagem = criada ? mensagemDeAcesso(criada.nome, criada.email, criada.senha, enderecoSistema()) : '';

  return (
    <section className="admin-nova-conta" aria-labelledby="nova-conta-titulo">
      <header>
        <div>
          <h2 id="nova-conta-titulo">Nova conta de cliente</h2>
          <p>O sistema gera uma senha provisória. O cliente troca pela dele depois de entrar.</p>
        </div>
        {!aberto && (
          <button type="button" className="primary" onClick={() => setAberto(true)}>
            Criar conta
          </button>
        )}
      </header>

      {aberto && (
        <form onSubmit={enviar}>
          <label>
            <span>Nome do cliente</span>
            <input name="name" required autoComplete="off" placeholder="Ex.: Ana Souza" />
          </label>
          <label>
            <span>E-mail do cliente</span>
            <input name="email" type="email" required autoComplete="off" placeholder="cliente@email.com" />
          </label>
          <label>
            <span>Estabelecimento</span>
            <input name="businessName" required autoComplete="off" placeholder="Ex.: Burger House" />
          </label>
          <div className="admin-nova-conta-acoes">
            <button type="submit" className="primary" disabled={enviando}>
              {enviando ? 'Criando…' : 'Criar e gerar senha'}
            </button>
            <button type="button" onClick={() => setAberto(false)} disabled={enviando}>
              Fechar
            </button>
          </div>
          {erro && (
            <p className="admin-error" role="alert">
              {erro}
            </p>
          )}
        </form>
      )}

      {criada && (
        <div className="admin-nova-conta-pronta" role="status">
          <p>
            <strong>Conta criada para {criada.email}.</strong> Anote ou envie agora: a senha não aparece de novo. Se
            precisar, gere um link de senha nova no cartão do cliente.
          </p>
          <dl>
            <div>
              <dt>E-mail</dt>
              <dd>{criada.email}</dd>
            </div>
            <div>
              <dt>Senha provisória</dt>
              <dd>
                <code>{criada.senha}</code>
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
            <button type="button" onClick={() => setCriada(null)}>
              Concluir
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
