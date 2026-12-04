import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LandingHeader } from '../components/landing/LandingHeader';
import { api } from '../services/api/client';
import './contato.css';

/**
 * Fale com a gente: o contato vai para a Central (Atendimento) e a equipe responde pelo telefone ou e-mail
 * informado. Substitui os botões que abriam um WhatsApp pessoal.
 */

const ASSUNTOS: Record<string, { titulo: string; mensagem: string }> = {
  inicio: { titulo: 'Quero vender no Delivery das Quebradas', mensagem: 'Tenho uma loja e quero vender pelo app.' },
  planos: { titulo: 'Quero saber dos planos', mensagem: 'Quero saber dos planos para a minha loja.' },
  baixar: { titulo: 'Quero baixar o sistema', mensagem: 'Quero o link para baixar o sistema no computador.' },
  entrar: { titulo: 'Preciso de ajuda para entrar', mensagem: '' },
  outro: { titulo: 'Fale com a gente', mensagem: '' }
};

export function Contato() {
  const [parametros] = useSearchParams();
  const origem = ASSUNTOS[parametros.get('origem') ?? ''] ? (parametros.get('origem') as string) : 'outro';
  const assunto = ASSUNTOS[origem]!;
  const [dados, setDados] = useState({
    nome: '',
    telefone: '',
    email: '',
    loja: '',
    mensagem: assunto.mensagem,
    site: ''
  });
  const [estado, setEstado] = useState<'editando' | 'enviando' | 'enviado'>('editando');
  const [erro, setErro] = useState('');
  const mudar = (campo: keyof typeof dados) => (evento: { target: { value: string } }) =>
    setDados((atual) => ({ ...atual, [campo]: evento.target.value }));

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    setErro('');
    setEstado('enviando');
    try {
      await api.enviarContato({ ...dados, origem });
      setEstado('enviado');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível enviar. Tente de novo.');
      setEstado('editando');
    }
  };

  return (
    <>
      <LandingHeader />
      <main className="contato">
        <section className="contato-cartao">
          {estado === 'enviado' ? (
            <div className="contato-enviado" role="status">
              <span className="contato-check" aria-hidden="true">
                ✓
              </span>
              <h1>Mensagem enviada</h1>
              <p>
                A equipe do Delivery das Quebradas responde pelo telefone que você informou, em horário comercial.
              </p>
              <a className="contato-botao" href="/">
                Voltar ao início
              </a>
            </div>
          ) : (
            <form onSubmit={(evento) => void enviar(evento)} noValidate>
              <span className="contato-selo">Fale com a gente</span>
              <h1>{assunto.titulo}</h1>
              <p className="contato-sub">Deixe o seu contato que a nossa equipe responde.</p>
              <label>
                <span>Seu nome</span>
                <input value={dados.nome} onChange={mudar('nome')} autoComplete="name" maxLength={80} required />
              </label>
              <label>
                <span>Telefone com DDD</span>
                <input
                  value={dados.telefone}
                  onChange={mudar('telefone')}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="(21) 99999-0000"
                  maxLength={24}
                  required
                />
              </label>
              <label>
                <span>
                  E-mail <small>(opcional)</small>
                </span>
                <input
                  type="email"
                  value={dados.email}
                  onChange={mudar('email')}
                  autoComplete="email"
                  maxLength={120}
                />
              </label>
              <label>
                <span>
                  Nome da loja <small>(opcional)</small>
                </span>
                <input value={dados.loja} onChange={mudar('loja')} autoComplete="organization" maxLength={80} />
              </label>
              <label>
                <span>Mensagem</span>
                <textarea value={dados.mensagem} onChange={mudar('mensagem')} rows={4} maxLength={1000} required />
              </label>
              {/* Campo escondido contra robôs. */}
              <input
                className="contato-site"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={dados.site}
                onChange={mudar('site')}
              />
              {erro && (
                <p className="contato-erro" role="alert">
                  {erro}
                </p>
              )}
              <button type="submit" className="contato-botao" disabled={estado === 'enviando'}>
                {estado === 'enviando' ? 'Enviando…' : 'Enviar mensagem'}
              </button>
            </form>
          )}
        </section>
      </main>
    </>
  );
}
