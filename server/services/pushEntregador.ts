import { createSign } from 'node:crypto';
import { mutateCollection, findOne } from '../database/repository';

/**
 * Notificação no celular do entregador (Firebase Cloud Messaging), para a oferta chegar com o app fechado ou a tela
 * bloqueada. Só funciona no app Android e com a conta de serviço do Firebase no .env do servidor
 * (FCM_CONTA_SERVICO: o JSON da conta de serviço em base64). Sem isso, nada é enviado e o app segue consultando
 * enquanto está aberto.
 */

export const COLECAO_PUSH = 'rede-push';
type PushGuardado = { id: string; token: string; atualizadoEm: string };
type ContaDeServico = { project_id: string; client_email: string; private_key: string };

let conta: ContaDeServico | null | undefined;
function contaDeServico(): ContaDeServico | null {
  if (conta !== undefined) return conta;
  const bruto = process.env.FCM_CONTA_SERVICO?.trim();
  if (!bruto) return (conta = null);
  try {
    const json = JSON.parse(bruto.startsWith('{') ? bruto : Buffer.from(bruto, 'base64').toString('utf8'));
    conta = json.project_id && json.client_email && json.private_key ? json : null;
  } catch {
    conta = null;
  }
  return conta ?? null;
}
export const pushLigado = () => Boolean(contaDeServico());

const base64url = (dados: string | Buffer) => Buffer.from(dados).toString('base64url');
let acesso: { token: string; expira: number } | undefined;

/** Token de acesso do Google (OAuth com a conta de serviço), guardado até perto de vencer. */
async function tokenDeAcesso(servico: ContaDeServico) {
  if (acesso && acesso.expira - 60_000 > Date.now()) return acesso.token;
  const agora = Math.floor(Date.now() / 1000);
  const cabecalho = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = base64url(
    JSON.stringify({
      iss: servico.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: agora,
      exp: agora + 3600
    })
  );
  const assinatura = createSign('RSA-SHA256').update(`${cabecalho}.${corpo}`).sign(servico.private_key);
  const resposta = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${cabecalho}.${corpo}.${base64url(assinatura)}`
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!resposta.ok) throw new Error(`Firebase recusou a conta de serviço (${resposta.status}).`);
  const dados = (await resposta.json()) as { access_token: string; expires_in: number };
  acesso = { token: dados.access_token, expira: Date.now() + dados.expires_in * 1000 };
  return acesso.token;
}

/** Guarda o endereço de notificação do celular do entregador (o app manda ao abrir). */
export async function guardarTokenPush(entregadorId: string, token: string) {
  await mutateCollection<PushGuardado, true>(COLECAO_PUSH, (itens) => ({
    items: [
      ...itens.filter((item) => item.id !== entregadorId),
      { id: entregadorId, token, atualizadoEm: new Date().toISOString() }
    ],
    result: true
  }));
}

const esquecer = (entregadorId: string) =>
  mutateCollection<PushGuardado, true>(COLECAO_PUSH, (itens) =>
    itens.some((item) => item.id === entregadorId)
      ? { items: itens.filter((item) => item.id !== entregadorId), result: true }
      : null
  );

/**
 * Avisa o entregador de uma oferta nova. Prioridade alta e validade de 20 s: se o celular só receber depois, a
 * notificação nem aparece (a oferta já passou).
 */
export async function avisarOfertaPorPush(
  entregadorId: string,
  oferta: { pedido: string; loja: string; repasseCentavos: number; segundos: number }
) {
  const servico = contaDeServico();
  if (!servico) return false;
  const guardado = await findOne<PushGuardado>(COLECAO_PUSH, entregadorId);
  if (!guardado) return false;
  const valor = (oferta.repasseCentavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const resposta = await fetch(`https://fcm.googleapis.com/v1/projects/${servico.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokenDeAcesso(servico)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: guardado.token,
        notification: { title: `Nova entrega: ${valor}`, body: `${oferta.loja} · toque para ver e aceitar` },
        data: { tipo: 'oferta', pedido: oferta.pedido },
        android: {
          priority: 'HIGH',
          ttl: `${oferta.segundos}s`,
          notification: {
            channel_id: 'ofertas',
            sound: 'default',
            default_vibrate_timings: true,
            visibility: 'PUBLIC',
            tag: `oferta-${oferta.pedido}`
          }
        }
      }
    }),
    signal: AbortSignal.timeout(8000)
  });
  // Celular trocado ou app desinstalado: o endereço não vale mais.
  if (resposta.status === 404 || resposta.status === 400) {
    const texto = await resposta.text().catch(() => '');
    if (texto.includes('UNREGISTERED') || texto.includes('INVALID_ARGUMENT')) await esquecer(entregadorId);
    return false;
  }
  return resposta.ok;
}
