import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import type { User } from '../../src/types';
import { AttemptLimiter } from '../auth/attempts';
import { mutateCollection, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { audit, requireStaffArea } from '../services/equipeInterna';
import { wrap } from '../utils/asyncHandler';

/**
 * "Fale com a gente" do site: quem quer vender, baixar o sistema ou tirar dúvida deixa o contato e a equipe responde
 * pela Central (Atendimento). Substitui os botões que abriam um WhatsApp pessoal.
 */
export type ContatoDoSite = {
  id: string;
  nome: string;
  telefone: string;
  email?: string;
  loja?: string;
  mensagem: string;
  /** De onde veio (página inicial, planos, baixar, entrar). */
  origem: string;
  situacao: 'novo' | 'respondido';
  criadoEm: string;
  respondidoEm?: string;
  respondidoPor?: string;
};

const COLECAO = 'contatos-site';
const ORIGENS = ['inicio', 'planos', 'baixar', 'entrar', 'outro'];
const tentativas = new AttemptLimiter(5, 60 * 60_000);
const texto = (valor: unknown, maximo: number) =>
  typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim().slice(0, maximo) : '';

const router = Router();

router.post(
  '/',
  wrap(async (req: Request, res) => {
    const chave = `contato:${req.ip}`;
    if (tentativas.blockedFor(chave))
      return res.status(429).json({ message: 'Muitas mensagens deste aparelho. Tente de novo mais tarde.' });
    // Campo escondido: robôs preenchem, pessoas não veem.
    if (texto(req.body?.site, 200)) return res.status(201).json({ ok: true });
    const nome = texto(req.body?.nome, 80);
    const telefone = texto(req.body?.telefone, 24).replace(/[^\d()+\s-]/g, '');
    const email = texto(req.body?.email, 120);
    const loja = texto(req.body?.loja, 80);
    const mensagem = typeof req.body?.mensagem === 'string' ? req.body.mensagem.trim().slice(0, 1000) : '';
    const origem = ORIGENS.includes(String(req.body?.origem)) ? String(req.body.origem) : 'outro';
    if (nome.length < 2) return res.status(400).json({ message: 'Informe o seu nome.' });
    if (telefone.replace(/\D/g, '').length < 10)
      return res.status(400).json({ message: 'Informe um telefone com DDD para a gente responder.' });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res.status(400).json({ message: 'Confira o e-mail ou deixe em branco.' });
    if (mensagem.length < 2) return res.status(400).json({ message: 'Escreva a sua mensagem.' });
    tentativas.record(chave);
    const contato: ContatoDoSite = {
      id: randomUUID(),
      nome,
      telefone,
      ...(email ? { email } : {}),
      ...(loja ? { loja } : {}),
      mensagem,
      origem,
      situacao: 'novo',
      criadoEm: new Date().toISOString()
    };
    await mutateCollection<ContatoDoSite, true>(COLECAO, (lista) => ({ items: [...lista, contato], result: true }));
    res.status(201).json({ ok: true });
  })
);

/* ---------- Central (atendimento) ---------- */

router.get(
  '/central',
  requireAuth,
  wrap(requireStaffArea('support')),
  wrap(async (_req, res) => {
    const lista = await readCollection<ContatoDoSite>(COLECAO);
    // Novos primeiro; dentro de cada grupo, o mais recente em cima.
    lista.sort(
      (a, b) =>
        Number(a.situacao !== 'novo') - Number(b.situacao !== 'novo') || b.criadoEm.localeCompare(a.criadoEm)
    );
    res.json({ contatos: lista.slice(0, 200) });
  })
);

router.post(
  '/central/:id/respondido',
  requireAuth,
  wrap(requireStaffArea('support')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const staff = res.locals.staff.user as User;
    const id = String(req.params.id);
    const achou = await mutateCollection<ContatoDoSite, true>(COLECAO, (lista) => {
      if (!lista.some((item) => item.id === id)) return null;
      const items = lista.map((item) =>
        item.id === id
          ? {
              ...item,
              situacao: 'respondido' as const,
              respondidoEm: new Date().toISOString(),
              respondidoPor: staff.name || staff.email
            }
          : item
      );
      return { items, result: true };
    });
    if (!achou) return res.status(404).json({ message: 'Contato não encontrado.' });
    await audit(staff, 'contato do site respondido', id);
    res.json({ ok: true });
  })
);

export default router;
