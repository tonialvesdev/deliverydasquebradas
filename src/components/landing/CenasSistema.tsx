import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import leo from '../../assets/agent-leo.jpg';
import lia from '../../assets/agent-lia.jpg';
import bruno from '../../assets/agent-bruno.jpg';
import nina from '../../assets/agent-nina.jpg';
import bia from '../../assets/agent-bia.jpg';
import max from '../../assets/agent-max.jpg';
import dante from '../../assets/agent-dante.jpg';

/** Uma cena: o texto de um lado e a janela do sistema do outro, com a animação que roda quando ela aparece. */
export type Cena = {
  id?: string;
  titulo: string;
  texto: string;
  janela: string;
  /** Tom do brilho do fundo enquanto a cena está na tela. */
  tom: string;
  conteudo: (visivel: boolean) => ReactNode;
};

/** Telefone sendo digitado (cena do cliente que volta). */
function Digitando({ texto, ativo }: { texto: string; ativo: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ativo) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setN(texto.length);
      return;
    }
    const timer = window.setInterval(() => setN((atual) => (atual >= texto.length ? atual : atual + 1)), 70);
    return () => window.clearInterval(timer);
  }, [ativo, texto]);
  return <span>{texto.slice(0, n)}</span>;
}

/** Cronômetro da cozinha correndo. */
function Cronometro({ inicio }: { inicio: number }) {
  const [segundos, setSegundos] = useState(inicio);
  useEffect(() => {
    const timer = window.setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const dois = (n: number) => String(n).padStart(2, '0');
  return (
    <span className="lp-num lp-timer">
      {dois(Math.floor(segundos / 60))}:{dois(segundos % 60)}
    </span>
  );
}

const AGENTES = [
  { nome: 'Leo', area: 'vendas e ticket', foto: leo },
  { nome: 'Lia', area: 'criativos', foto: lia },
  { nome: 'Bruno', area: 'financeiro', foto: bruno },
  { nome: 'Nina', area: 'fidelização', foto: nina }
];
const EM_BREVE = [
  { nome: 'Bia', area: 'marketing', foto: bia },
  { nome: 'Max', area: 'tráfego pago', foto: max },
  { nome: 'Dante', area: 'gestão', foto: dante }
];

export const CENAS: Cena[] = [
  {
    titulo: 'Cardápio digital.',
    texto: 'Seu cliente pede pelo link, em poucos toques, e paga como preferir.',
    janela: 'Cardápio digital · Burger da Casa',
    tom: 'rgba(252, 190, 20, .20)',
    conteudo: () => (
      <>
        <div className="lp-item">
          <span className="lp-ph" />
          <span>
            <b>Smash da casa</b>
            <small>Pão, blend 120 g, cheddar</small>
          </span>
          <span className="lp-add pulse">+</span>
        </div>
        <div className="lp-item">
          <span className="lp-ph b" />
          <span>
            <b>Batata crocante</b>
            <small>Porção média</small>
          </span>
          <span className="lp-add">+</span>
        </div>
        <div className="lp-item">
          <span className="lp-ph c" />
          <span>
            <b>Açaí 500 ml</b>
            <small>Com 2 complementos</small>
          </span>
          <span className="lp-add">+</span>
        </div>
        <div className="lp-cartbar">
          <span>Ver carrinho · 2 itens</span>
          <span className="lp-num">R$ 71,80</span>
        </div>
      </>
    )
  },
  {
    titulo: 'Pizza do jeito certo.',
    texto: 'Tamanhos com preço, meio a meio e a borda perguntada para cada pizza.',
    janela: 'Cardápio digital · Pizza',
    tom: 'rgba(240,168,60,.20)',
    conteudo: () => (
      <>
        <div className="lp-row">
          <b>Pizza Portuguesa</b>
          <span className="lp-chip lime">2 pizzas</span>
        </div>
        <div className="lp-sizes">
          <span>Média · R$ 42</span>
          <span className="sel">Grande · R$ 58</span>
        </div>
        <div className="lp-borda">
          <b>Pizza 1 · Borda</b>
          <span className="lp-num">+ R$ 9</span>
          <small>Catupiry</small>
        </div>
        <div className="lp-borda">
          <b>Pizza 2 · Borda</b>
          <span className="lp-num">+ R$ 8</span>
          <small>Cheddar</small>
        </div>
        <div className="lp-total">
          <span>Adicionar</span>
          <span className="lp-num">R$ 133,00</span>
        </div>
      </>
    )
  },
  {
    titulo: 'PDV num quadro só.',
    texto: 'Novos, em preparo e em entrega: cada pedido anda de coluna em coluna.',
    janela: 'PDV · Quadro de pedidos',
    tom: 'rgba(252, 190, 20, .18)',
    conteudo: () => (
      <div className="lp-cols">
        <div className="lp-col">
          <h4>
            <span>Novos</span>
          </h4>
          <div className="lp-tk" style={{ visibility: 'hidden' }}>
            <b>#1846</b>2 × Smash da casa
          </div>
          <div className="lp-tk">
            <b>#1847</b>1 × Açaí 500 ml
          </div>
        </div>
        <div className="lp-col">
          <h4>
            <span>Em preparo</span>
          </h4>
          <div className="lp-tk" style={{ visibility: 'hidden' }}>
            <b>#1846</b>2 × Smash da casa
          </div>
          <div className="lp-tk">
            <b>#1843</b>Pizza calabresa
          </div>
        </div>
        <div className="lp-col">
          <h4>
            <span>Em entrega</span>
          </h4>
          <div className="lp-tk">
            <b>#1840</b>Marmita executiva
          </div>
        </div>
        <div className="lp-tk lp-mover">
          <b>#1846</b>2 × Smash da casa
        </div>
      </div>
    )
  },
  {
    titulo: 'Cozinha em tempo real.',
    texto: 'O pedido aparece na hora, com o tempo correndo e as observações à vista.',
    janela: 'Cozinha · Tempo real',
    tom: 'rgba(242,92,61,.14)',
    conteudo: (visivel) => (
      <div className="lp-kds">
        <div className="lp-kd">
          <div className="lp-row">
            <span className="lp-num big">#1846</span>
            <span className="lp-chip amber">Delivery</span>
          </div>
          {visivel ? <Cronometro inicio={12 * 60 + 4} /> : <span className="lp-num lp-timer">12:04</span>}
          <ul>
            <li>2× Smash da casa</li>
            <li>1× Batata crocante</li>
            <li>Obs.: sem cebola</li>
          </ul>
          <span className="lp-ready">Pronto</span>
        </div>
        <div className="lp-kd">
          <div className="lp-row">
            <span className="lp-num big">#1843</span>
            <span className="lp-chip lime">Retirada</span>
          </div>
          <span className="lp-num lp-timer">08:31</span>
          <ul>
            <li>1× Pizza Grande</li>
            <li>Borda: Catupiry</li>
          </ul>
          <span className="lp-ready">Pronto</span>
        </div>
      </div>
    )
  },
  {
    titulo: 'Robô no WhatsApp.',
    texto: 'Responde, pede o CEP e já diz a taxa da área de entrega.',
    janela: 'WhatsApp · Robô de respostas',
    tom: 'rgba(46,155,92,.18)',
    conteudo: () => (
      <div className="lp-chat">
        <div className="lp-msg in">Oi! Vocês entregam no CEP 12345-678?</div>
        <div className="lp-msg out">
          Entregamos sim! 🛵 A taxa para a Vila do Sabor é <b>R$ 7,00</b>. Quer ver o cardápio?
        </div>
        <div className="lp-msg in">Quero! Manda o link</div>
        <div className="lp-msg out">Aqui está o cardápio da loja 😋</div>
      </div>
    )
  },
  {
    titulo: 'Entregador escolhido.',
    texto: 'Um toque no capacete: ele recebe a entrega e o cliente sabe quem vai levar.',
    janela: 'PDV · Entregador',
    tom: 'rgba(240,168,60,.18)',
    conteudo: () => (
      <>
        <div className="lp-row">
          <b>Pedido #1846 · Delivery</b>
          <span className="lp-chip amber">Em preparo</span>
        </div>
        <div className="lp-helmet-list">
          <div>
            Rafa <small>moto</small>
          </div>
          <div className="pick">
            Caio <small>moto</small>
          </div>
          <div>
            Bruna <small>bike</small>
          </div>
        </div>
        <div className="lp-sent">
          Para o cliente: “Quem fará a entrega do seu pedido #1846 é o entregador Caio. 🛵 Contato: (21) 98888-0000”
        </div>
      </>
    )
  },
  {
    titulo: 'Comanda impressa.',
    texto: 'Saiu do preparo, a comanda sai sozinha na impressora da cozinha.',
    janela: 'Impressão · Comanda automática',
    tom: 'rgba(252, 190, 20, .16)',
    conteudo: () => (
      <div className="lp-printer">
        <div className="lp-slot" />
        <div className="lp-feed">
          <div className="lp-paper">
            <div className="lp-row">
              <b>Comanda · Delivery</b>
              <span>19:42</span>
            </div>
            <div className="lp-num" style={{ fontSize: 24 }}>
              Pedido #1846
            </div>
            <hr />
            <div className="lp-row">
              <span>2× Smash da casa</span>
              <span className="lp-num">59,80</span>
            </div>
            <div className="lp-row">
              <span>1× Batata crocante</span>
              <span className="lp-num">12,00</span>
            </div>
            <hr />
            <div className="lp-row">
              <b>Total</b>
              <span className="lp-num" style={{ fontSize: 20 }}>
                R$ 78,80
              </span>
            </div>
          </div>
        </div>
      </div>
    )
  },
  {
    titulo: 'Cliente que volta.',
    texto: 'Pelo telefone, o PDV mostra o histórico e os endereços que ele já usou.',
    janela: 'PDV · Novo pedido',
    tom: 'rgba(184, 12, 0, .20)',
    conteudo: (visivel) => (
      <>
        <small style={{ color: 'var(--muted)' }}>Telefone</small>
        <div className="lp-phone-field">
          <Digitando texto="(21) 98765-4321" ativo={visivel} />
          <span className="lp-caret" />
        </div>
        <div className="lp-history">
          <div>
            <small>Pedidos</small>
            <span className="lp-num">12</span>
          </div>
          <div>
            <small>Total gasto</small>
            <span className="lp-num">R$ 486,00</span>
          </div>
          <div className="lp-addr">
            <span className="sel">Rua das Laranjeiras do Sabor, 120</span>
            <span>Trabalho · Av. Central da Vila, 45</span>
            <span>Outro endereço</span>
          </div>
        </div>
      </>
    )
  },
  {
    id: 'time-ia',
    titulo: 'Seu time de IA.',
    texto: 'Agentes que encontram onde vender mais e dizem o que fazer primeiro.',
    janela: 'Equipe de IA · Diagnóstico',
    tom: 'rgba(252, 190, 20, .22)',
    conteudo: () => (
      <>
        <div className="lp-team">
          {AGENTES.map((agente, i) => (
            <div key={agente.nome} style={{ '--i': i } as CSSProperties}>
              <img className="lp-av" src={agente.foto} alt={`Foto de ${agente.nome}`} width={44} height={44} />
              <b>{agente.nome}</b>
              <small>{agente.area}</small>
            </div>
          ))}
        </div>
        <div className="lp-soon">
          <em>Em breve:</em>
          {EM_BREVE.map((agente) => (
            <span key={agente.nome}>
              <img src={agente.foto} alt="" width={26} height={26} />
              {agente.nome} · {agente.area}
            </span>
          ))}
        </div>
        <div className="lp-insight">
          <b>Oportunidade detectada:</b> 38 clientes não pedem há mais de 30 dias. Uma campanha para eles pode trazer a
          próxima onda de pedidos.
        </div>
      </>
    )
  }
];
