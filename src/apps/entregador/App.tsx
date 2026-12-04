import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { ENTRAR_COM_CONTA_DO_GESTOR } from '../../config/recursos';
import {
  documentoAtual,
  documentosExigidos,
  documentosVencendo,
  ETAPAS,
  NOME_DIA,
  NOME_DOCUMENTO,
  NOME_SITUACAO,
  NOME_TURNO,
  NOME_VEICULO,
  podeEditar,
  type EntregadorRede,
  type Etapa,
  type TipoDocumento,
  type TipoPix,
  type Turno,
  type VeiculoRede
} from '../../utils/redeEntregadores';
import { api, sair, temSessao, tokenDoGestor, type Situacao } from './api';
import { fotoParaEnvio } from './foto';
import { TermoDoEntregador } from './Termo';
import { InstalarApp } from './Instalar';
import { AppDeTrabalho, pararRastreioNativo } from './Trabalho';

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo.');
const quando = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo'
      })
    : '';

function Marca() {
  return (
    <div className="ent-marca">
      <img src="/entregador-96.png" alt="" width={30} height={30} />
      <span>
        Entregador <em>DDQ</em>
      </span>
    </div>
  );
}

function Topo({ children }: { children?: ReactNode }) {
  return (
    <header className="ent-topo">
      <Marca />
      {children}
    </header>
  );
}

/* ---------- sem sessão ---------- */

function BoasVindas() {
  return (
    <main className="ent-tela ent-boas-vindas">
      <Topo>
        <h1>Entregue com o Delivery das Quebradas</h1>
        <p>Faça entregas para as lojas do seu bairro, no seu horário, e receba o repasse no Pix.</p>
      </Topo>
      <section className="ent-corpo">
        <ol className="ent-como">
          <li>
            <strong>Cadastre-se pelo celular</strong>
            <span>Seus dados, o veículo, onde quer rodar e a chave Pix.</span>
          </li>
          <li>
            <strong>Envie os documentos</strong>
            <span>Moto ou carro: CNH. Bicicleta ou a pé: um documento com foto. E uma selfie.</span>
          </li>
          <li>
            <strong>Aguarde a aprovação</strong>
            <span>A equipe confere e avisa. Depois é só ficar online e aceitar as entregas.</span>
          </li>
        </ol>
        <p className="ent-requisito">É preciso ter 18 anos ou mais.</p>
        <InstalarApp />
      </section>
      <footer className="ent-pe">
        <Link className="ent-botao is-secundario" to="/entrar">
          Já tenho conta
        </Link>
        <Link className="ent-botao" to="/criar-conta">
          Quero ser entregador
        </Link>
      </footer>
    </main>
  );
}

function Entrar({ aoEntrar }: { aoEntrar: (situacao: Situacao) => void }) {
  const [telefone, setTelefone] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);
  // Equipe: 5 toques no título trocam o celular pelo e-mail da conta do gestor. Não há botão para o público.
  const [toques, setToques] = useState(0);
  const equipe = toques >= 5;
  const [desafio, setDesafio] = useState<{ desafio: string; aviso?: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    setIndo(true);
    setErro('');
    try {
      if (desafio) aoEntrar(await api.confirmarCodigoDaEquipe(desafio.desafio, codigo));
      else if (equipe) {
        const resultado = await api.entrarComEquipe(telefone.trim(), senha);
        if ('desafio' in resultado) setDesafio(resultado);
        else aoEntrar(resultado);
      } else aoEntrar(await api.entrar(telefone, senha));
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setIndo(false);
    }
  };
  return (
    <main className="ent-tela">
      <Topo>
        <h1 onClick={() => setToques((atual) => atual + 1)}>{equipe ? 'Entrar (equipe)' : 'Entrar'}</h1>
      </Topo>
      <form className="ent-corpo ent-form" onSubmit={enviar} id="form-entrar">
        {desafio ? (
          <label className="ent-campo">
            <span>Código da verificação em duas etapas</span>
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\s/g, ''))}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
            />
            {desafio.aviso && <small>{desafio.aviso}</small>}
          </label>
        ) : (
          <>
            <label className="ent-campo">
              <span>{equipe ? 'E-mail da conta do gestor' : 'Celular com DDD'}</span>
              <input
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                inputMode={equipe ? 'email' : 'tel'}
                type={equipe ? 'email' : 'text'}
                autoComplete={equipe ? 'username' : 'tel'}
                placeholder={equipe ? 'voce@email.com' : '(21) 98888-7777'}
                required
              />
            </label>
            <label className="ent-campo">
              <span>Senha</span>
              <input
                type="password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
          </>
        )}
        {erro && (
          <p className="ent-erro" role="alert">
            {erro}
          </p>
        )}
      </form>
      <footer className="ent-pe">
        <Link className="ent-botao is-secundario is-curto" to="/">
          Voltar
        </Link>
        <button className="ent-botao" type="submit" form="form-entrar" disabled={indo}>
          {indo ? 'Entrando…' : 'Entrar'}
        </button>
      </footer>
    </main>
  );
}

function CriarConta({ aoEntrar }: { aoEntrar: (situacao: Situacao) => void }) {
  const [dados, setDados] = useState({ nome: '', telefone: '', cpf: '', nascimento: '', senha: '' });
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);
  const mudar = (campo: keyof typeof dados) => (e: { target: { value: string } }) =>
    setDados((atual) => ({ ...atual, [campo]: e.target.value }));
  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    setIndo(true);
    setErro('');
    try {
      aoEntrar(await api.criarConta(dados));
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setIndo(false);
    }
  };
  return (
    <main className="ent-tela">
      <Topo>
        <h1>Criar conta</h1>
        <p>Com o celular e a senha você entra de novo e acompanha o cadastro.</p>
      </Topo>
      <form className="ent-corpo ent-form" onSubmit={enviar} id="form-criar">
        <label className="ent-campo">
          <span>Nome completo</span>
          <input value={dados.nome} onChange={mudar('nome')} autoComplete="name" required />
        </label>
        <label className="ent-campo">
          <span>Celular com DDD</span>
          <input
            value={dados.telefone}
            onChange={mudar('telefone')}
            inputMode="tel"
            autoComplete="tel"
            placeholder="(21) 98888-7777"
            required
          />
        </label>
        <div className="ent-dupla">
          <label className="ent-campo">
            <span>CPF</span>
            <input
              value={dados.cpf}
              onChange={mudar('cpf')}
              inputMode="numeric"
              placeholder="000.000.000-00"
              required
            />
          </label>
          <label className="ent-campo">
            <span>Nascimento</span>
            <input type="date" value={dados.nascimento} onChange={mudar('nascimento')} required />
          </label>
        </div>
        <label className="ent-campo">
          <span>Senha (8 ou mais caracteres)</span>
          <input
            type="password"
            value={dados.senha}
            onChange={mudar('senha')}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </label>
        {erro && (
          <p className="ent-erro" role="alert">
            {erro}
          </p>
        )}
      </form>
      <footer className="ent-pe">
        <Link className="ent-botao is-secundario is-curto" to="/">
          Voltar
        </Link>
        <button className="ent-botao" type="submit" form="form-criar" disabled={indo}>
          {indo ? 'Criando…' : 'Criar conta'}
        </button>
      </footer>
    </main>
  );
}

/* ---------- cadastro em etapas ---------- */

type PropsEtapa = {
  entregador: EntregadorRede;
  aoMudar: (situacao: Situacao) => void;
  setErro: (texto: string) => void;
};

/** Cada etapa guarda o que foi digitado e entrega, ao Continuar, os campos a salvar. */
type Salvar = () => Promise<Record<string, unknown>>;

function EtapaDados({ entregador, registrar }: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  const [dados, setDados] = useState({
    nome: entregador.nome,
    telefone: entregador.telefone,
    cpf: entregador.cpf,
    nascimento: entregador.nascimento,
    email: entregador.email ?? '',
    cidade: entregador.cidade ?? '',
    uf: entregador.uf ?? 'RJ'
  });
  // Conta da equipe (sem cadastro) começa sem celular, CPF e nascimento: pede aqui.
  const completar = !entregador.telefone || !entregador.cpf || !entregador.nascimento;
  registrar(async () => {
    const enviar: Record<string, unknown> = { email: dados.email, cidade: dados.cidade, uf: dados.uf };
    if (completar)
      Object.assign(enviar, {
        nome: dados.nome,
        telefone: dados.telefone,
        cpf: dados.cpf,
        nascimento: dados.nascimento
      });
    return enviar;
  });
  const mudar = (campo: keyof typeof dados) => (e: { target: { value: string } }) =>
    setDados((atual) => ({ ...atual, [campo]: e.target.value }));
  return (
    <div className="ent-form">
      {completar && (
        <>
          <label className="ent-campo">
            <span>Nome completo</span>
            <input value={dados.nome} onChange={mudar('nome')} />
          </label>
          <label className="ent-campo">
            <span>Celular com DDD</span>
            <input value={dados.telefone} onChange={mudar('telefone')} inputMode="tel" placeholder="(21) 98888-7777" />
          </label>
          <div className="ent-dupla">
            <label className="ent-campo">
              <span>CPF</span>
              <input value={dados.cpf} onChange={mudar('cpf')} inputMode="numeric" />
            </label>
            <label className="ent-campo">
              <span>Nascimento</span>
              <input type="date" value={dados.nascimento} onChange={mudar('nascimento')} />
            </label>
          </div>
        </>
      )}
      <label className="ent-campo">
        <span>E-mail (opcional, para avisos do cadastro)</span>
        <input type="email" value={dados.email} onChange={mudar('email')} autoComplete="email" />
      </label>
      <div className="ent-dupla is-cidade">
        <label className="ent-campo">
          <span>Cidade</span>
          <input value={dados.cidade} onChange={mudar('cidade')} autoComplete="address-level2" />
        </label>
        <label className="ent-campo">
          <span>Estado</span>
          <select value={dados.uf} onChange={mudar('uf')}>
            {UFS.map((uf) => (
              <option key={uf}>{uf}</option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function EtapaVeiculo({ entregador, registrar }: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  const [veiculo, setVeiculo] = useState<VeiculoRede | undefined>(entregador.veiculo);
  const [placa, setPlaca] = useState(entregador.placa ?? '');
  const [ear, setEar] = useState(Boolean(entregador.cnhEar));
  const comPlaca = veiculo === 'moto' || veiculo === 'carro';
  registrar(async () => ({ veiculo, ...(comPlaca ? { placa } : {}), ...(veiculo === 'moto' ? { cnhEar: ear } : {}) }));
  return (
    <div className="ent-form">
      <div className="ent-opcoes" role="radiogroup" aria-label="Veículo">
        {(Object.keys(NOME_VEICULO) as VeiculoRede[]).map((item) => (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={veiculo === item}
            className={veiculo === item ? 'is-marcado' : ''}
            onClick={() => setVeiculo(item)}
          >
            {NOME_VEICULO[item]}
          </button>
        ))}
      </div>
      {comPlaca && (
        <label className="ent-campo">
          <span>Placa</span>
          <input
            value={placa}
            onChange={(e) => setPlaca(e.target.value.toUpperCase())}
            placeholder="ABC1D23"
            maxLength={8}
          />
        </label>
      )}
      {veiculo === 'moto' && (
        <label className="ent-marcar">
          <input type="checkbox" checked={ear} onChange={(e) => setEar(e.target.checked)} />
          <span>
            Minha CNH tem a observação <b>EAR</b> (Exerce Atividade Remunerada), exigida para fazer entregas de moto.
          </span>
        </label>
      )}
      {veiculo && (
        <p className="ent-dica">
          Documentos que vamos pedir:{' '}
          {documentosExigidos(veiculo)
            .map((tipo) => NOME_DOCUMENTO[tipo])
            .join(' e ')}
          .
        </p>
      )}
    </div>
  );
}

function EtapaAtuacao({ entregador, registrar }: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  const [bairros, setBairros] = useState(entregador.bairros);
  const [novo, setNovo] = useState('');
  const [dias, setDias] = useState(entregador.dias);
  const [turnos, setTurnos] = useState<Turno[]>(entregador.turnos);
  const adicionar = () => {
    const nome = novo.trim();
    if (nome && !bairros.some((item) => item.toLowerCase() === nome.toLowerCase())) setBairros([...bairros, nome]);
    setNovo('');
  };
  registrar(async () => ({ bairros: novo.trim() ? [...bairros, novo.trim()] : bairros, dias, turnos }));
  const alternar = <T,>(lista: T[], item: T) =>
    lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item];
  return (
    <div className="ent-form">
      <div className="ent-campo">
        <span>Bairros onde quer entregar</span>
        <div className="ent-bairro-novo">
          <input
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                adicionar();
              }
            }}
            placeholder="Ex.: Curicica"
            aria-label="Nome do bairro"
          />
          <button type="button" onClick={adicionar}>
            Adicionar
          </button>
        </div>
        {bairros.length > 0 && (
          <ul className="ent-chips" aria-label="Bairros escolhidos">
            {bairros.map((bairro) => (
              <li key={bairro}>
                {bairro}
                <button
                  type="button"
                  aria-label={`Tirar ${bairro}`}
                  onClick={() => setBairros(bairros.filter((b) => b !== bairro))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ent-campo">
        <span>Dias em que costuma trabalhar</span>
        <div className="ent-opcoes is-dias" role="group" aria-label="Dias">
          {[1, 2, 3, 4, 5, 6, 0].map((dia) => (
            <button
              key={dia}
              type="button"
              aria-pressed={dias.includes(dia)}
              className={dias.includes(dia) ? 'is-marcado' : ''}
              onClick={() => setDias(alternar(dias, dia))}
            >
              {NOME_DIA[dia]}
            </button>
          ))}
        </div>
      </div>
      <div className="ent-campo">
        <span>Turnos</span>
        <div className="ent-opcoes" role="group" aria-label="Turnos">
          {(Object.keys(NOME_TURNO) as Turno[]).map((turno) => (
            <button
              key={turno}
              type="button"
              aria-pressed={turnos.includes(turno)}
              className={turnos.includes(turno) ? 'is-marcado' : ''}
              onClick={() => setTurnos(alternar(turnos, turno))}
            >
              {NOME_TURNO[turno]}
            </button>
          ))}
        </div>
      </div>
      <p className="ent-dica">
        Isso não prende você: serve para sabermos onde já há entregadores antes de abrir a rede.
      </p>
    </div>
  );
}

const DICA_DOCUMENTO: Record<TipoDocumento, string> = {
  cnh: 'A CNH aberta, inteira na foto, sem reflexo, com a observação EAR à vista. Pode ser a digital (print do app).',
  crlv: 'O documento do veículo (CRLV) do ano, inteiro e legível. Pode ser o digital (print do app).',
  documento_foto: 'RG ou CNH, frente com a foto, inteiro e legível.',
  antecedentes:
    'Certidão de antecedentes criminais da Polícia Federal (gratuita, sai na hora no site gov.br). Foto ou print da certidão inteira.',
  selfie: 'Seu rosto e o documento bem visíveis, sem óculos escuros nem boné.'
};

function FotoDoDocumento({ entregador, tipo, aoMudar, setErro }: PropsEtapa & { tipo: TipoDocumento }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const atual = documentoAtual(entregador, tipo);
  const escolher = async (arquivo?: File) => {
    if (!arquivo) return;
    setEnviando(true);
    setErro('');
    try {
      aoMudar(await api.enviarDocumento(tipo, await fotoParaEnvio(arquivo)));
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = '';
    }
  };
  const situacao = atual?.situacao;
  return (
    <article className={`ent-doc${situacao === 'reprovado' ? ' is-reprovado' : ''}`}>
      <span className={`ent-doc-foto${situacao && situacao !== 'reprovado' ? ' is-ok' : ''}`} aria-hidden="true">
        {situacao === 'reprovado' ? '!' : situacao ? '✓' : '📷'}
      </span>
      <div>
        <strong>{NOME_DOCUMENTO[tipo]}</strong>
        <small>
          {situacao === 'reprovado'
            ? `Precisa de outra foto: ${atual?.motivo ?? ''}`
            : situacao === 'aprovado'
              ? 'Conferido pela equipe'
              : situacao
                ? `Enviada ${quando(atual?.enviadoEm)}`
                : DICA_DOCUMENTO[tipo]}
        </small>
        <input
          ref={entrada}
          type="file"
          accept="image/*"
          capture={tipo === 'selfie' ? 'user' : 'environment'}
          hidden
          onChange={(e) => void escolher(e.target.files?.[0])}
        />
        {situacao !== 'aprovado' && (
          <button
            type="button"
            className={`ent-doc-acao${situacao && situacao !== 'reprovado' ? ' is-leve' : ''}`}
            onClick={() => entrada.current?.click()}
            disabled={enviando}
          >
            {enviando
              ? 'Enviando…'
              : situacao
                ? situacao === 'reprovado'
                  ? 'Enviar de novo'
                  : 'Trocar foto'
                : 'Tirar foto'}
          </button>
        )}
      </div>
    </article>
  );
}

function EtapaDocumentos(props: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  props.registrar(async () => ({}));
  const exigidos = documentosExigidos(props.entregador.veiculo);
  if (!exigidos.length) return <p className="ent-dica">Escolha o veículo antes: os documentos dependem dele.</p>;
  return (
    <div className="ent-form">
      <p className="ent-dica is-destaque">
        As fotos ficam guardadas com segurança e só a equipe de verificação vê. A localização gravada pelo celular é
        removida antes do envio.
      </p>
      {exigidos.map((tipo) => (
        <FotoDoDocumento key={tipo} {...props} tipo={tipo} />
      ))}
    </div>
  );
}

function EtapaPix({ entregador, registrar }: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  // A chave é sempre o CPF do próprio entregador: o repasse só vai para uma conta no nome dele.
  registrar(async () => ({ pix: { tipo: 'cpf' as TipoPix, chave: entregador.cpf } }));
  const cpf = entregador.cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return (
    <div className="ent-form">
      <label className="ent-campo">
        <span>Chave Pix (o seu CPF)</span>
        <input value={cpf} readOnly aria-readonly="true" />
      </label>
      <p className="ent-dica is-destaque">
        O repasse cai toda quarta-feira na conta com a chave Pix do seu CPF. Se ainda não tem, cadastre o CPF como chave
        no app do seu banco.
      </p>
    </div>
  );
}

function EtapaTermo({ entregador, registrar }: PropsEtapa & { registrar: (salvar: Salvar) => void }) {
  const [aceito, setAceito] = useState(Boolean(entregador.termo));
  registrar(async () => ({ termo: aceito }));
  return (
    <div className="ent-form">
      <div className="ent-termo">
        <TermoDoEntregador />
      </div>
      <label className="ent-marcar">
        <input type="checkbox" checked={aceito} onChange={(e) => setAceito(e.target.checked)} />
        <span>Li e aceito o termo do entregador e o uso dos meus dados descrito acima.</span>
      </label>
    </div>
  );
}

const COMPONENTE_DA_ETAPA: Record<Etapa, typeof EtapaDados> = {
  dados: EtapaDados,
  veiculo: EtapaVeiculo,
  atuacao: EtapaAtuacao,
  documentos: EtapaDocumentos,
  pix: EtapaPix,
  termo: EtapaTermo
};

function Cadastro({ situacao, aoMudar }: { situacao: Situacao; aoMudar: (situacao: Situacao) => void }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const indice = Math.max(
    0,
    ETAPAS.findIndex((item) => item.id === params.get('etapa'))
  );
  const etapa = ETAPAS[indice];
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const salvar = useRef<Salvar>(async () => ({}));
  const registrar = useCallback((funcao: Salvar) => {
    salvar.current = funcao;
  }, []);
  useEffect(() => setErro(''), [indice]);
  if (!podeEditar(situacao.entregador.situacao)) return <Navigate to="/" replace />;
  const ultima = indice === ETAPAS.length - 1;
  const irPara = (proxima: number) => setParams({ etapa: ETAPAS[proxima].id });
  const continuar = async () => {
    setSalvando(true);
    setErro('');
    try {
      const dados = await salvar.current();
      const atualizado = Object.keys(dados).length ? await api.salvar(dados) : situacao;
      aoMudar(atualizado);
      if (!ultima) return irPara(indice + 1);
      if (atualizado.falta.length) {
        setErro(`Ainda falta: ${atualizado.falta[0].texto}`);
        return irPara(ETAPAS.findIndex((item) => item.id === atualizado.falta[0].etapa));
      }
      aoMudar(await api.enviarParaAnalise());
      navigate('/', { replace: true });
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setSalvando(false);
    }
  };
  const Componente = COMPONENTE_DA_ETAPA[etapa.id];
  return (
    <main className="ent-tela">
      <Topo>
        <div className="ent-passos" aria-hidden="true">
          {ETAPAS.map((item, posicao) => (
            <span key={item.id} className={posicao < indice ? 'is-feito' : posicao === indice ? 'is-agora' : ''} />
          ))}
        </div>
        <small>
          Etapa {indice + 1} de {ETAPAS.length}
        </small>
        <h1>{etapa.nome}</h1>
      </Topo>
      <section className="ent-corpo">
        <Componente
          key={etapa.id}
          entregador={situacao.entregador}
          aoMudar={aoMudar}
          setErro={setErro}
          registrar={registrar}
        />
        {erro && (
          <p className="ent-erro" role="alert">
            {erro}
          </p>
        )}
      </section>
      <footer className="ent-pe">
        {indice > 0 ? (
          <button type="button" className="ent-botao is-secundario is-curto" onClick={() => irPara(indice - 1)}>
            Voltar
          </button>
        ) : (
          <Link className="ent-botao is-secundario is-curto" to="/">
            Voltar
          </Link>
        )}
        <button type="button" className="ent-botao" onClick={() => void continuar()} disabled={salvando}>
          {salvando ? 'Salvando…' : ultima ? 'Enviar para análise' : 'Continuar'}
        </button>
      </footer>
    </main>
  );
}

/* ---------- situação ---------- */

const PASSOS_DA_SITUACAO = ['Cadastro enviado', 'Análise da equipe', 'Aprovação', 'Primeiras entregas'];

function Painel({ situacao, aoSair }: { situacao: Situacao; aoSair: () => void }) {
  const { entregador, falta } = situacao;
  const primeiroNome = entregador.nome.split(' ')[0];
  const reprovados = entregador.documentos.filter((item) => item.situacao === 'reprovado');
  const etapaAtual = entregador.situacao === 'aprovado' ? 3 : 1;
  const titulo: Record<EntregadorRede['situacao'], string> = {
    rascunho: falta.length ? 'Termine seu cadastro' : 'Tudo pronto para enviar',
    em_analise: 'Estamos conferindo seus dados',
    pendente: reprovados.length === 1 ? 'Falta só uma foto' : 'Precisamos de uma correção',
    aprovado: 'Cadastro aprovado!',
    recusado: 'Cadastro não aprovado',
    suspenso: 'Cadastro suspenso'
  };
  const texto: Record<EntregadorRede['situacao'], string> = {
    rascunho: falta.length
      ? `Faltam ${falta.length} ${falta.length === 1 ? 'item' : 'itens'}. Você continua de onde parou.`
      : 'Revise e envie para a equipe conferir.',
    em_analise: 'A equipe confere os documentos, normalmente em até 2 dias úteis. Você recebe o resultado aqui.',
    pendente: 'A equipe conferiu e precisa de um ajuste antes de aprovar.',
    aprovado: 'Bem-vindo à rede. Assim que as entregas abrirem na sua região, você fica online por aqui.',
    recusado: entregador.motivo ? `Motivo: ${entregador.motivo}` : 'Fale com o suporte se tiver dúvidas.',
    suspenso: entregador.motivo ? `Motivo: ${entregador.motivo}` : 'Fale com o suporte se tiver dúvidas.'
  };
  const primeiraEtapa = falta[0]?.etapa ?? 'dados';
  return (
    <main className="ent-tela">
      <Topo>
        <h1>Olá, {primeiroNome}</h1>
        {entregador.contaGestor && <small className="ent-teste">Conta da equipe (sem cadastro)</small>}
      </Topo>
      <section className="ent-corpo">
        <div className={`ent-situacao is-${entregador.situacao}`}>
          <span className="ent-estado">{NOME_SITUACAO[entregador.situacao]}</span>
          <h2>{titulo[entregador.situacao]}</h2>
          <p>{texto[entregador.situacao]}</p>
          {podeEditar(entregador.situacao) && (
            <Link className="ent-botao is-claro" to={`/cadastro?etapa=${primeiraEtapa}`}>
              {entregador.situacao === 'pendente'
                ? 'Corrigir agora'
                : falta.length
                  ? 'Continuar cadastro'
                  : 'Revisar e enviar'}
            </Link>
          )}
        </div>
        {entregador.situacao === 'pendente' && (
          <div className="ent-correcao">
            {entregador.motivo && <p>“{entregador.motivo}”</p>}
            {reprovados.map((documento) => (
              <p key={documento.arquivo}>
                <strong>{NOME_DOCUMENTO[documento.tipo]}:</strong> {documento.motivo}
              </p>
            ))}
          </div>
        )}
        {entregador.situacao !== 'rascunho' && entregador.situacao !== 'recusado' && (
          <ol className="ent-trilha">
            {PASSOS_DA_SITUACAO.map((passo, posicao) => (
              <li key={passo} className={posicao < etapaAtual ? 'is-feito' : posicao === etapaAtual ? 'is-agora' : ''}>
                <span>
                  {posicao === 1 && entregador.situacao === 'pendente' ? 'Correção pedida' : passo}
                  <small>
                    {posicao === 0
                      ? quando(entregador.enviadoEm)
                      : posicao === 2 && entregador.aprovadoEm
                        ? quando(entregador.aprovadoEm)
                        : posicao === 2
                          ? 'Normalmente em até 2 dias úteis'
                          : posicao === 3
                            ? 'Assim que a rede abrir na sua região'
                            : ''}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        )}
        <dl className="ent-resumo">
          <div>
            <dt>Veículo</dt>
            <dd>
              {entregador.veiculo
                ? `${NOME_VEICULO[entregador.veiculo]}${entregador.placa ? ` · ${entregador.placa}` : ''}`
                : '—'}
            </dd>
          </div>
          <div>
            <dt>Onde</dt>
            <dd>{entregador.bairros.join(', ') || '—'}</dd>
          </div>
        </dl>
      </section>
      <footer className="ent-pe">
        <Link className="ent-botao is-secundario" to="/conta">
          Minha conta
        </Link>
        <button type="button" className="ent-botao is-secundario" onClick={aoSair}>
          Sair
        </button>
      </footer>
    </main>
  );
}

function MinhaConta({
  situacao,
  aoSair,
  aoMudar,
  nasAbas = false
}: {
  situacao: Situacao;
  aoSair: () => void;
  /** Troca de um documento que vence (só o aprovado, dentro das abas). */
  aoMudar?: (situacao: Situacao) => void;
  /** Dentro das abas do entregador aprovado: sem topo e sem o botão Voltar (as abas fazem isso). */
  nasAbas?: boolean;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const { entregador } = situacao;
  const vencendo = documentosVencendo(entregador, new Date().toISOString().slice(0, 10));
  const excluir = async () => {
    setErro('');
    try {
      await api.excluirConta(senha);
      aoSair();
    } catch (falha) {
      setErro(mensagem(falha));
    }
  };
  const corpo = (
    <section className="ent-corpo">
      <dl className="ent-resumo">
        <div>
          <dt>Nome</dt>
          <dd>{entregador.nome}</dd>
        </div>
        <div>
          <dt>Celular</dt>
          <dd>{entregador.telefone || '—'}</dd>
        </div>
        <div>
          <dt>Cidade</dt>
          <dd>{entregador.cidade ? `${entregador.cidade}/${entregador.uf}` : '—'}</dd>
        </div>
        {entregador.veiculo && (
          <div>
            <dt>Veículo</dt>
            <dd>
              {NOME_VEICULO[entregador.veiculo]}
              {entregador.placa ? ` · ${entregador.placa}` : ''}
            </dd>
          </div>
        )}
      </dl>
      {nasAbas && aoMudar && vencendo.length > 0 && (
        <div className="ent-renovar">
          <h2>Documentos para trocar</h2>
          <p className="ent-dica is-destaque">
            Envie a foto do documento novo. Com documento vencido, você não recebe entregas até a equipe conferir.
          </p>
          {vencendo.map((item) => (
            <FotoDoDocumento
              key={item.tipo}
              entregador={entregador}
              tipo={item.tipo}
              aoMudar={aoMudar}
              setErro={setErro}
            />
          ))}
        </div>
      )}
      {nasAbas && (
        <button type="button" className="ent-botao is-secundario trb-sair" onClick={aoSair}>
          Sair do app
        </button>
      )}
      <div className="ent-perigo">
        <h2>Excluir minha conta</h2>
        <p>
          Você sai na hora e não recebe mais entregas. Pela lei e para os pagamentos, as fotos dos documentos ficam
          guardadas por 6 meses e nome, CPF e Pix por 5 anos; depois são apagados. Não dá para desfazer.
        </p>
        {!confirmar ? (
          <button type="button" className="ent-botao is-perigo" onClick={() => setConfirmar(true)}>
            Excluir minha conta
          </button>
        ) : (
          <>
            {!entregador.contaGestor && (
              <label className="ent-campo">
                <span>Digite sua senha para confirmar</span>
                <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} />
              </label>
            )}
            <button type="button" className="ent-botao is-perigo" onClick={() => void excluir()}>
              Confirmar exclusão
            </button>
          </>
        )}
        {erro && (
          <p className="ent-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
    </section>
  );
  if (nasAbas) return corpo;
  return (
    <main className="ent-tela">
      <Topo>
        <h1>Minha conta</h1>
      </Topo>
      {corpo}
      <footer className="ent-pe">
        <Link className="ent-botao is-secundario" to="/">
          Voltar
        </Link>
      </footer>
    </main>
  );
}

/* ---------- app ---------- */

export function App() {
  const navigate = useNavigate();
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const [carregando, setCarregando] = useState(temSessao());
  const [erroGeral, setErroGeral] = useState('');

  useEffect(() => {
    // Equipe: a Central abre /entregador?equipe=1 e a sessão dela vira uma conta de teste, sem cadastro.
    // No app público não existe botão para isso.
    if (ENTRAR_COM_CONTA_DO_GESTOR && new URLSearchParams(window.location.search).has('equipe') && tokenDoGestor()) {
      setCarregando(true);
      window.history.replaceState(null, '', window.location.pathname);
      api
        .entrarComGestor()
        .then(setSituacao)
        .catch((falha) => setErroGeral(mensagem(falha)))
        .finally(() => setCarregando(false));
      return;
    }
    if (!temSessao()) return;
    api
      .eu()
      .then(setSituacao)
      .catch((falha) => setErroGeral(mensagem(falha)))
      .finally(() => setCarregando(false));
  }, []);

  const aoEntrar = (nova: Situacao) => {
    setSituacao(nova);
    navigate('/', { replace: true });
  };
  const aoSair = () => {
    pararRastreioNativo();
    sair();
    setSituacao(null);
    navigate('/', { replace: true });
  };

  if (carregando)
    return (
      <main className="ent-tela ent-carregando">
        <Marca />
        <p>Carregando…</p>
      </main>
    );
  if (!situacao)
    return (
      <>
        {erroGeral && temSessao() && <p className="ent-erro is-faixa">{erroGeral}</p>}
        <Routes>
          <Route path="/entrar" element={<Entrar aoEntrar={aoEntrar} />} />
          <Route path="/criar-conta" element={<CriarConta aoEntrar={aoEntrar} />} />
          <Route path="*" element={<BoasVindas />} />
        </Routes>
      </>
    );
  // Aprovado: o app de trabalho, com as abas (Início, Ganhos, Corridas, Conta).
  if (situacao.entregador.situacao === 'aprovado')
    return (
      <AppDeTrabalho
        situacao={situacao}
        conta={<MinhaConta situacao={situacao} aoSair={aoSair} aoMudar={setSituacao} nasAbas />}
      />
    );
  return (
    <Routes>
      <Route path="/cadastro" element={<Cadastro situacao={situacao} aoMudar={setSituacao} />} />
      <Route path="/conta" element={<MinhaConta situacao={situacao} aoSair={aoSair} />} />
      <Route path="*" element={<Painel situacao={situacao} aoSair={aoSair} />} />
    </Routes>
  );
}
