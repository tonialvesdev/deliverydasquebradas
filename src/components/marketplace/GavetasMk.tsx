import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { linkConsultor } from '../../config/empresa';
import { ThemeToggle } from '../ThemeToggle';
import { contaCliente, mascaraCelular, celularValido, type ClienteConta } from '../../services/contaCliente';
import { addressDetail, addressId, type SavedAddress } from '../../utils/marketplace';
import { Icone, type IconeNav } from './IconesMk';

/**
 * Gavetas do app do cliente (menu da conta, sacola) e a escolha do endereço de entrega. A gaveta é um <dialog>
 * modal: Esc fecha, o foco fica dentro e o fundo escurece.
 */

function useModal(onFechar: () => void) {
  const caixa = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = caixa.current;
    if (dialog && !dialog.open) dialog.showModal?.();
  }, []);
  const fechar = () => caixa.current?.close();
  const props = {
    ref: caixa,
    onClose: onFechar,
    // Clique no fundo escuro (fora da caixa) fecha.
    onMouseDown: (event: React.MouseEvent<HTMLDialogElement>) => {
      if (event.target === event.currentTarget) fechar();
    }
  };
  return { props, fechar };
}

function Gaveta({
  titulo,
  rotulo,
  onFechar,
  children
}: {
  titulo: ReactNode;
  rotulo: string;
  onFechar: () => void;
  children: (fechar: () => void) => ReactNode;
}) {
  const { props, fechar } = useModal(onFechar);
  return (
    <dialog {...props} className="mk-gaveta" aria-label={rotulo}>
      <div className="mk-gaveta-topo">
        <div className="mk-gaveta-titulo">{titulo}</div>
        <button type="button" className="mk-icone-btn" onClick={fechar} aria-label="Fechar">
          <Icone nome="fechar" tamanho={20} />
        </button>
      </div>
      <div className="mk-gaveta-corpo">{children(fechar)}</div>
    </dialog>
  );
}

/* ---------- perfil (aba do app) ---------- */

type DestinoConta = 'pedidos' | 'favoritos' | 'enderecos';

const celularBonito = (celular: string) => celular.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');

export function PerfilConta({ cliente, onIr }: { cliente: ClienteConta; onIr: (destino: DestinoConta) => void }) {
  const [tela, setTela] = useState<'menu' | 'dados' | 'excluir'>('menu');
  const partes = cliente.nome.trim().split(/\s+/);
  const iniciais = ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
  const item = (icone: IconeNav, texto: string, acao: () => void) => (
    <li>
      <button type="button" onClick={acao}>
        <span className="mk-menu-icone">
          <Icone nome={icone} tamanho={18} />
        </span>
        {texto}
        <Icone nome="direita" tamanho={16} />
      </button>
    </li>
  );
  return (
    <section className="mk-perfil" aria-labelledby="mk-perfil-titulo">
      {tela === 'dados' ? (
        <MeusDados cliente={cliente} onVoltar={() => setTela('menu')} onExcluir={() => setTela('excluir')} />
      ) : tela === 'excluir' ? (
        <ExcluirConta onVoltar={() => setTela('dados')} />
      ) : (
        <>
          <div className="mk-eu">
            <span className="mk-eu-avatar" aria-hidden="true">
              {iniciais || '?'}
            </span>
            <h1 id="mk-perfil-titulo">{cliente.nome}</h1>
            <small>
              {cliente.email} · {celularBonito(cliente.celular)}
            </small>
          </div>
          <ul className="mk-menu">
            {item('pedidos', 'Meus pedidos', () => onIr('pedidos'))}
            {item('local', 'Endereços', () => onIr('enderecos'))}
            {item('favoritos', 'Favoritos', () => onIr('favoritos'))}
            {item('dados', 'Meus dados', () => setTela('dados'))}
            <li>
              <a href={linkConsultor('outro')}>
                <span className="mk-menu-icone">
                  <Icone nome="ajuda" tamanho={18} />
                </span>
                Ajuda
                <Icone nome="direita" tamanho={16} />
              </a>
            </li>
            <li className="mk-menu-tema">
              <span className="mk-menu-icone">
                <Icone nome="tema" tamanho={18} />
              </span>
              Aparência
              <ThemeToggle />
            </li>
            <li>
              <button type="button" className="mk-menu-sair" onClick={() => contaCliente.sair()}>
                <span className="mk-menu-icone">
                  <Icone nome="sair" tamanho={18} />
                </span>
                Sair
              </button>
            </li>
          </ul>
        </>
      )}
    </section>
  );
}

function MeusDados({
  cliente,
  onVoltar,
  onExcluir
}: {
  cliente: ClienteConta;
  onVoltar: () => void;
  onExcluir: () => void;
}) {
  const [nome, setNome] = useState(cliente.nome);
  const [celular, setCelular] = useState(mascaraCelular(cliente.celular));
  const [aviso, setAviso] = useState<{ texto: string; ok?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const salvar = async (event: FormEvent) => {
    event.preventDefault();
    if (nome.trim().length < 2) return setAviso({ texto: 'Informe seu nome.' });
    if (!celularValido(celular)) return setAviso({ texto: 'Informe o celular com DDD, como (11) 91234-5678.' });
    setOcupado(true);
    try {
      await contaCliente.atualizar({ nome, celular });
      setAviso({ texto: 'Dados salvos.', ok: true });
    } catch (erro) {
      setAviso({ texto: erro instanceof Error ? erro.message : 'Não foi possível salvar.' });
    } finally {
      setOcupado(false);
    }
  };
  return (
    <form className="mk-dados" onSubmit={salvar}>
      <button type="button" className="mk-voltar" onClick={onVoltar}>
        <Icone nome="esquerda" tamanho={18} /> Meus dados
      </button>
      <label>
        <span>Nome</span>
        <input value={nome} onChange={(event) => setNome(event.target.value)} autoComplete="name" maxLength={80} />
      </label>
      <label>
        <span>E-mail</span>
        <input value={cliente.email} readOnly aria-readonly="true" />
      </label>
      <label>
        <span>Celular com DDD</span>
        <input
          value={celular}
          onChange={(event) => setCelular(mascaraCelular(event.target.value))}
          inputMode="tel"
          autoComplete="tel-national"
        />
      </label>
      {aviso && (
        <p className={aviso.ok ? 'mk-ok' : 'mk-aviso'} role="status">
          {aviso.texto}
        </p>
      )}
      <button type="submit" className="mk-btn" disabled={ocupado}>
        {ocupado ? 'Salvando…' : 'Salvar'}
      </button>
      <button type="button" className="mk-link-perigo" onClick={onExcluir}>
        Excluir minha conta
      </button>
    </form>
  );
}

function ExcluirConta({ onVoltar }: { onVoltar: () => void }) {
  const [aviso, setAviso] = useState('');
  return (
    <div className="mk-dados">
      <button type="button" className="mk-voltar" onClick={onVoltar}>
        <Icone nome="esquerda" tamanho={18} /> Excluir conta
      </button>
      <p>
        Excluir a conta apaga seu nome, e-mail e celular do app. Os pedidos já feitos continuam com as lojas. Não dá
        para desfazer.
      </p>
      {aviso && (
        <p className="mk-aviso" role="alert">
          {aviso}
        </p>
      )}
      <button
        type="button"
        className="mk-btn perigo"
        onClick={() =>
          void contaCliente.excluir().catch((erro: Error) => setAviso(erro.message || 'Não foi possível excluir.'))
        }
      >
        Excluir de vez
      </button>
      <button type="button" className="mk-btn ghost" onClick={onVoltar}>
        Manter minha conta
      </button>
    </div>
  );
}

/* ---------- sacola ---------- */

export interface SacolaAberta {
  slug: string;
  items: number;
  nome: string;
  logo?: string;
}

export function SacolaGaveta({ sacolas, onFechar }: { sacolas: SacolaAberta[]; onFechar: () => void }) {
  return (
    <Gaveta titulo={<h2>Sua sacola</h2>} rotulo="Sacola" onFechar={onFechar}>
      {(fechar) =>
        sacolas.length === 0 ? (
          <div className="mk-sacola-vazia">
            <span className="mk-sacola-vazia-icone" aria-hidden="true">
              <Icone nome="sacola" tamanho={40} />
            </span>
            <strong>Sua sacola está vazia</strong>
            <p>Escolha uma loja e adicione itens.</p>
            <button type="button" className="mk-btn" onClick={fechar}>
              Ver lojas
            </button>
          </div>
        ) : (
          <ul className="mk-sacolas">
            {sacolas.map((sacola) => (
              <li key={sacola.slug}>
                <span className="mk-card-logo">
                  {sacola.logo ? <img src={sacola.logo} alt="" /> : <Icone nome="sacola" />}
                </span>
                <span className="mk-sacolas-texto">
                  <strong>{sacola.nome}</strong>
                  <small>
                    {sacola.items} {sacola.items === 1 ? 'item' : 'itens'}
                  </small>
                </span>
                <Link className="mk-btn" to={`/pedido/${encodeURIComponent(sacola.slug)}?via=app&sacola=1`}>
                  Ver sacola
                </Link>
              </li>
            ))}
          </ul>
        )
      }
    </Gaveta>
  );
}

/* ---------- endereço de entrega ---------- */

const ICONE_DO_APELIDO: Record<NonNullable<SavedAddress['apelido']>, IconeNav> = {
  casa: 'casa',
  trabalho: 'trabalho',
  outro: 'local'
};
const NOME_DO_APELIDO = { casa: 'Casa', trabalho: 'Trabalho', outro: '' } as const;

export function tituloDoEndereco(endereco: SavedAddress) {
  const rua = [endereco.street, endereco.number].filter(Boolean).join(', ');
  const apelido = endereco.apelido ? NOME_DO_APELIDO[endereco.apelido] : '';
  return apelido || rua || endereco.label || 'Minha localização';
}

export function EscolherEndereco({
  enderecos,
  atual,
  onEscolher,
  onRemover,
  onNovo,
  onFechar
}: {
  enderecos: SavedAddress[];
  atual: SavedAddress | null;
  onEscolher: (endereco: SavedAddress) => void;
  onRemover: (endereco: SavedAddress) => void;
  onNovo: () => void;
  onFechar: () => void;
}) {
  const { props, fechar } = useModal(onFechar);
  const idAtual = atual ? addressId(atual) : '';
  const [menuDe, setMenuDe] = useState<string | null>(null);
  return (
    <dialog {...props} className="mk-dialog mk-enderecos" aria-labelledby="mk-enderecos-titulo">
      <div className="mk-enderecos-topo">
        <span className="mk-enderecos-selo" aria-hidden="true">
          <Icone nome="local" tamanho={28} />
        </span>
        <h2 id="mk-enderecos-titulo">Onde você quer receber seu pedido?</h2>
        <p>As entregas são feitas no portão ou na portaria.</p>
        <button type="button" className="mk-icone-btn mk-enderecos-fechar" onClick={fechar} aria-label="Fechar">
          <Icone nome="fechar" tamanho={20} />
        </button>
      </div>
      <button type="button" className="mk-endereco-novo" onClick={onNovo}>
        <Icone nome="mais_um" tamanho={18} />
        <span>
          <strong>Adicionar endereço</strong>
          <small>Pelo CEP ou pela sua localização</small>
        </span>
      </button>
      {enderecos.length > 0 && (
        <ul className="mk-lista-enderecos">
          {enderecos.map((endereco) => {
            const id = addressId(endereco);
            const escolhido = id === idAtual;
            const apelido = endereco.apelido ? NOME_DO_APELIDO[endereco.apelido] : '';
            const rua = [endereco.street, endereco.number].filter(Boolean).join(', ');
            return (
              <li key={id} className={escolhido ? 'is-on' : undefined}>
                <button
                  type="button"
                  className="mk-endereco-item"
                  aria-current={escolhido || undefined}
                  onClick={() => {
                    onEscolher(endereco);
                    fechar();
                  }}
                >
                  <Icone nome={endereco.apelido ? ICONE_DO_APELIDO[endereco.apelido] : 'historico'} />
                  <span>
                    <strong>{apelido || rua || endereco.label}</strong>
                    <small>{apelido && rua ? `${rua} · ${addressDetail(endereco)}` : addressDetail(endereco)}</small>
                  </span>
                </button>
                <button
                  type="button"
                  className="mk-icone-btn"
                  aria-label={`Opções de ${tituloDoEndereco(endereco)}`}
                  aria-expanded={menuDe === id}
                  onClick={() => setMenuDe(menuDe === id ? null : id)}
                >
                  <Icone nome="mais" />
                </button>
                {menuDe === id && (
                  <button
                    type="button"
                    className="mk-endereco-remover"
                    onClick={() => {
                      onRemover(endereco);
                      setMenuDe(null);
                    }}
                  >
                    <Icone nome="lixo" tamanho={16} /> Remover
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </dialog>
  );
}

/* ---------- carrossel com setas (PC) ---------- */

export function Carrossel({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  const trilho = useRef<HTMLDivElement | null>(null);
  const [pontas, setPontas] = useState({ inicio: true, fim: true });
  const medir = () => {
    const el = trilho.current;
    if (!el) return;
    setPontas({ inicio: el.scrollLeft <= 4, fim: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(() => {
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [children]);
  const rolar = (sentido: 1 | -1) => {
    const el = trilho.current;
    if (!el) return;
    const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: sentido * el.clientWidth * 0.8, behavior: reduzido ? 'auto' : 'smooth' });
  };
  return (
    <div className="mk-carrossel-caixa">
      {!pontas.inicio && (
        <button type="button" className="mk-seta is-esq" onClick={() => rolar(-1)} aria-label={`${rotulo}: anteriores`}>
          <Icone nome="esquerda" tamanho={20} />
        </button>
      )}
      <div className="mk-carrossel" ref={trilho} onScroll={medir}>
        {children}
      </div>
      {!pontas.fim && (
        <button type="button" className="mk-seta is-dir" onClick={() => rolar(1)} aria-label={`${rotulo}: próximos`}>
          <Icone nome="direita" tamanho={20} />
        </button>
      )}
    </div>
  );
}
