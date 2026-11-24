import type { LeadStatus } from './crm';

/**
 * Mensagem pronta para chamar um lead do funil no WhatsApp, pela etapa em que ele está. Funciona sem IA;
 * com o Leo ligado, a loja pode pedir uma versão escrita por ele (que usa a anotação do lead).
 */
export function leadMessage(input: { name: string; status: LeadStatus; store: string; menuLink: string }) {
  const first = input.name.trim().split(/\s+/)[0] || '';
  const hello = first && first !== 'Contato' ? `Oi, ${first}!` : 'Oi!';
  const link = input.menuLink ? ` ${input.menuLink}` : '';
  const store = input.store ? ` da ${input.store}` : '';
  switch (input.status) {
    case 'new':
      return `${hello} Aqui é${store}. Vi que você falou com a gente: posso te ajudar a fazer o pedido? O cardápio completo está aqui:${link}`;
    case 'contacted':
      return `${hello} Passando para saber se ficou alguma dúvida. Se quiser, já dá para pedir por aqui:${link}`;
    case 'qualified':
      return `${hello} Seu pedido está a um clique: é só escolher no cardápio e finalizar.${link} Qualquer coisa, me chama aqui.`;
    case 'won':
      return `${hello} Obrigado pelo pedido! Quando quiser de novo, o cardápio fica aqui:${link}`;
    case 'lost':
      return `${hello} Faz um tempo que a gente conversou. Temos novidades no cardápio, dá uma olhada:${link}`;
  }
}
