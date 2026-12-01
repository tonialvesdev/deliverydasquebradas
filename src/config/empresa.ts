/**
 * Dados de quem vende o Delivery das Quebradas. Aparecem nos Termos de uso, na Política de
 * privacidade e nos avisos de suporte. São lidos das variáveis VITE_* no momento
 * do build (arquivo .env), para não precisar mexer no código.
 */
const env = import.meta.env;
const value = (name: string) => String(env[name] ?? '').trim();

export const EMPRESA = {
  marca: value('VITE_EMPRESA_MARCA') || 'Delivery das Quebradas',
  razaoSocial: value('VITE_EMPRESA_RAZAO_SOCIAL'),
  cnpj: value('VITE_EMPRESA_CNPJ'),
  cidade: value('VITE_EMPRESA_CIDADE'),
  emailSuporte: value('VITE_SUPORTE_EMAIL'),
  whatsappSuporte: value('VITE_SUPORTE_WHATSAPP'),
  /** WhatsApp do consultor comercial: para onde vão os botões de compra da página inicial. */
  whatsappVendas: value('VITE_VENDAS_WHATSAPP') || '5521970316482',
  /** Data da versão atual dos termos e da política (AAAA-MM-DD). */
  versaoDocumentos: value('VITE_DOCUMENTOS_VERSAO') || '2026-11-05'
};

/** Como falar com o suporte, com o que estiver configurado. */
export function contatoSuporte() {
  const partes = [
    EMPRESA.whatsappSuporte && `WhatsApp ${EMPRESA.whatsappSuporte}`,
    EMPRESA.emailSuporte && `e-mail ${EMPRESA.emailSuporte}`
  ].filter(Boolean);
  return partes.length ? partes.join(' ou ') : 'o canal de suporte informado na contratação';
}

/** Link do WhatsApp do consultor, com a mensagem já escrita. Aceita o número com ou sem pontuação. */
export function linkConsultor(mensagem = 'Olá! Vim pelo site e quero conhecer o Delivery das Quebradas.') {
  const numero = EMPRESA.whatsappVendas.replace(/\D/g, '');
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

/** Identificação legal da empresa, ou o nome da marca enquanto os dados não forem preenchidos. */
export function identificacaoEmpresa() {
  const nome = EMPRESA.razaoSocial || EMPRESA.marca;
  return EMPRESA.cnpj ? `${nome}, inscrita no CNPJ ${EMPRESA.cnpj}` : nome;
}
