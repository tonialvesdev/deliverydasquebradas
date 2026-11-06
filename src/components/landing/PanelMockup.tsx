import { Icon } from '../Icon';
import type { IconName } from '../Icon';

const SIDE: IconName[] = ['home', 'receipt', 'cart', 'scooter', 'users', 'chat'];

const COLUMNS: { title: string; tone: 'new' | 'cook' | 'go'; orders: { id: string; item: string; meta: string }[] }[] =
  [
    {
      title: 'Novos',
      tone: 'new',
      orders: [
        { id: '#1846', item: '3 × Pastel de queijo', meta: 'R$ 36 · agora' },
        { id: '#1845', item: '1 × Açaí 500 ml', meta: 'R$ 21 · 1 min' },
        { id: '#1844', item: '2 × Smash da casa', meta: 'R$ 74 · 3 min' }
      ]
    },
    {
      title: 'Em preparo',
      tone: 'cook',
      orders: [
        { id: '#1843', item: 'Pizza calabresa', meta: 'R$ 52 · 8 min' },
        { id: '#1842', item: 'Combo família', meta: 'R$ 118 · 12 min' }
      ]
    },
    {
      title: 'Saiu para entrega',
      tone: 'go',
      orders: [
        { id: '#1840', item: 'Marmita executiva', meta: 'R$ 29 · Rafa' },
        { id: '#1839', item: '2 × X-bacon', meta: 'R$ 58 · Rafa' }
      ]
    }
  ];

/**
 * Prévia do painel de pedidos montada só com HTML/CSS (nada de imagem).
 * A inclinação em 3D e o endireitar com a rolagem ficam no CSS (.mockup).
 */
export function PanelMockup() {
  return (
    <div className="mockup-stage" aria-hidden="true">
      <div className="mockup">
        <div className="mockup-chrome">
          <i />
          <i />
          <i />
          <span>Exemplo ilustrativo</span>
        </div>
        <div className="mockup-body">
          <aside className="mockup-side">
            <span className="mockup-mark">
              <img src="/favicon.svg" alt="" />
            </span>
            {SIDE.map((name, index) => (
              <span key={name} className={index === 1 ? 'is-on' : ''}>
                <Icon name={name} />
              </span>
            ))}
          </aside>
          <div className="mockup-main">
            <div className="mockup-kpis">
              <div>
                <small>Pedidos hoje</small>
                <strong>128</strong>
              </div>
              <div>
                <small>Faturamento</small>
                <strong>R$ 9.480</strong>
              </div>
              <div>
                <small>Ticket médio</small>
                <strong>R$ 74</strong>
              </div>
            </div>
            <div className="mockup-cols">
              {COLUMNS.map((column) => (
                <div key={column.title} className={`mockup-col is-${column.tone}`}>
                  <h4>
                    {column.title}
                    <em>{column.orders.length}</em>
                  </h4>
                  {column.orders.map((order) => (
                    <div key={order.id} className="mockup-order">
                      <b>{order.id}</b>
                      <span>{order.item}</span>
                      <small>{order.meta}</small>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
