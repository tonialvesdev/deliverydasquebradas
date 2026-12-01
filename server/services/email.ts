/**
 * Envio de e-mail pela API da Resend (https://resend.com, plano gratuito de
 * 3.000 e-mails por mês). Sem RESEND_API_KEY e EMAIL_FROM configurados, o
 * sistema funciona normalmente e só não envia e-mail: a recuperação de senha
 * passa a ser feita pelo suporte (link gerado na área de administração).
 */
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());

export async function sendEmail(message: { to: string; subject: string; text: string; html: string }) {
  if (!emailConfigured()) throw new Error('Envio de e-mail não configurado.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: [message.to],
      subject: message.subject,
      text: message.text,
      html: message.html
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error(`O serviço de e-mail respondeu ${response.status}.`);
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character]!
  );

export function passwordResetEmail(name: string, link: string) {
  const first = name.trim().split(/\s+/)[0] || 'olá';
  return {
    subject: 'Redefinir sua senha do Delivery das Quebradas',
    text: `Olá, ${first}!\n\nRecebemos um pedido para redefinir a senha da sua conta no Delivery das Quebradas.\nAbra o link abaixo em até 1 hora para criar uma senha nova:\n\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#101010;line-height:1.5"><p>Olá, ${escapeHtml(first)}!</p><p>Recebemos um pedido para redefinir a senha da sua conta no Delivery das Quebradas.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#101010;color:#fff;text-decoration:none;font-weight:bold">Criar senha nova</a></p><p style="color:#6f7890;font-size:13px">O link vale por 1 hora. Se não foi você, ignore este e-mail: sua senha continua a mesma.</p></div>`
  };
}

export function emailConfirmationEmail(name: string, link: string) {
  const first = name.trim().split(/\s+/)[0] || 'olá';
  return {
    subject: 'Confirme seu e-mail no Delivery das Quebradas',
    text: `Olá, ${first}!\n\nFalta pouco para publicar o seu cardápio. Abra o link abaixo em até 7 dias para confirmar o seu e-mail:\n\n${link}\n\nSe não foi você quem criou esta conta, ignore este e-mail.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#101010;line-height:1.5"><p>Olá, ${escapeHtml(first)}!</p><p>Falta pouco para publicar o seu cardápio. Confirme o seu e-mail para a loja começar a receber pedidos.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;background:#101010;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Confirmar e-mail</a></p><p style="color:#555555;font-size:13px">O link vale por 7 dias. Se não foi você quem criou esta conta, ignore este e-mail.</p></div>`
  };
}
