/**
 * Recursos do painel desligados por decisão do negócio. Para religar, troque aqui e a variável
 * correspondente no servidor.
 */

/** Botão "Importar com IA" no gestor de cardápio (servidor: IMPORTAR_CARDAPIO_IA=1). Desligado em 27/11/2026. */
export const IMPORTAR_CARDAPIO_IA = false;

/**
 * Atendente de IA no WhatsApp (servidor: ATENDENTE_IA=1). Desligado em 27/11/2026: as respostas automáticas por
 * palavra-chave atendem bem e não custam IA por conversa. Esconde a aba, o item na barra do PDV e as menções.
 */
export const ATENDENTE_IA = false;

/**
 * Equipe de IA (Leo, Bia, Lia, Nina, Bruno, Dante...): desligada no Delivery das Quebradas em 01/12/2026, por decisão
 * do negócio. Esconde o item e a lista de agentes do menu, os cartões "Pedir análise", o "Escrever com o Leo", a
 * foto criada pela Lia e as menções nas telas de entrada e nos planos.
 */
export const EQUIPE_IA = false;

/**
 * WhatsApp: fora do Delivery das Quebradas em 01/12/2026, por decisão do negócio. A conversa com o cliente é pelo
 * chat do pedido (módulo Chat no painel, e o chat na tela de acompanhamento do pedido). Esconde o módulo WhatsApp,
 * o Robô do WhatsApp, as mensagens automáticas por WhatsApp, a faixa de "WhatsApp desconectado" e os botões
 * de WhatsApp do cardápio e do acompanhamento.
 */
export const WHATSAPP = false;

/**
 * Planos com nome e preço na página /planos. Desligado em 02/12/2026 até os planos do Delivery das Quebradas serem
 * definidos: o botão "Conheça os planos" continua, e a página só convida a falar com a equipe.
 */
export const PLANOS_PUBLICADOS = false;

/**
 * PROVISÓRIO (fase de testes): o app do entregador aceita entrar com a conta do gestor (só administradores e equipe
 * interna), sem criar outra senha. Desligar (false) quando o sistema estiver pronto; o cadastro próprio do entregador
 * (telefone e senha) continua funcionando.
 */
export const ENTRAR_COM_CONTA_DO_GESTOR = true;
