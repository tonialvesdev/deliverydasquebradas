import { Link } from 'react-router-dom';
import { linkConsultor } from '../config/empresa';
import { Logo } from '../components/ui';

/** Colunas dos planos: ficam em branco até os planos (nomes e valores) serem definidos. */
const COLUNAS = 3;

/** O que o sistema faz hoje; cada plano marca o que inclui quando a tabela for preenchida. */
const RECURSOS = [
  'Gestor de pedidos',
  'Histórico de pedidos',
  'Cardápio',
  'Horários e áreas de entrega',
  'Entregadores',
  'Cozinha',
  'Impressão de comandas',
  'Integração com o iFood'
];

/** Planos ainda sem nomes e valores: a tabela fica pronta e vazia, para ser preenchida depois. */
export function Plans() {
  const colunas = Array.from({ length: COLUNAS }, (_, indice) => indice);
  return (
    <main className="pricing">
      <header className="pricing-top">
        <Logo />
        <Link to="/dashboard">‹ Voltar ao painel</Link>
      </header>

      <section className="pricing-hero">
        <h1>Planos</h1>
        <p>
          Os planos do Delivery das Quebradas estão sendo preparados. Os nomes e os valores entram nesta tabela em
          breve; enquanto isso, use o sistema à vontade.
        </p>
      </section>

      <section className="pricing-compare" aria-label="Tabela de planos">
        <div className="pricing-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Recurso</th>
                {colunas.map((coluna) => (
                  <th key={coluna} className="pricing-vazio" aria-label="Plano a definir" />
                ))}
              </tr>
            </thead>
            <tbody>
              {RECURSOS.map((recurso) => (
                <tr key={recurso}>
                  <td>{recurso}</td>
                  {colunas.map((coluna) => (
                    <td key={coluna} className="pricing-check" />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="pricing-rodape">
        <a
          className="pricing-contato"
          href={linkConsultor('Olá! Quero saber dos planos do Delivery das Quebradas para a minha loja.')}
          target="_blank"
          rel="noreferrer"
        >
          Falar com a equipe
        </a>
      </p>
    </main>
  );
}
