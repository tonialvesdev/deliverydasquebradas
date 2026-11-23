import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { User } from '../../src/types';
import { isStaffRole, staffRoleLabel } from '../../src/config/equipeInterna';
import { hashPassword } from '../auth/password';
import { collectionCounts, mutateCollection, readCollection } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { databasePage, HIDDEN_COLLECTION } from '../services/bancoConsulta';
import { audit, requireStaffArea, staffOf } from '../services/equipeInterna';
import { gerarSenhaProvisoria } from '../services/novaConta';
import { addTicketMessage, listTickets, setTicketStatus, TicketError } from '../services/chamados';
import { ticketText } from '../../src/utils/chamados';
import { wrap } from '../utils/asyncHandler';

/**
 * Painel de administração da equipe interna: quem sou e o que posso abrir, cadastro de funcionários
 * (só administrador) e consulta ao banco (só leitura, dados pessoais mascarados).
 */
const router = Router();
router.use(requireAuth);

router.get(
  '/me',
  wrap(async (req: AuthenticatedRequest, res) => {
    const { user, areas, needsTwoFactor } = await staffOf(req.userId!);
    if (!user || (!areas.length && !needsTwoFactor))
      return res.status(403).json({ message: 'Esta área é só para a equipe MaisPedidos.' });
    res.json({
      name: user.name,
      email: user.email,
      role: user.role === 'admin' ? 'admin' : user.staffRole,
      areas,
      // Administrador e dev backend: sem a verificação em duas etapas, o painel só mostra a ativação dela.
      needsTwoFactor
    });
  })
);

/* ---------- Equipe interna (só administrador) ---------- */

const publicStaff = (user: User) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role === 'admin' ? ('admin' as const) : user.staffRole,
  createdAt: user.createdAt,
  senhaProvisoria: Boolean(user.senhaProvisoria)
});

router.get(
  '/staff',
  wrap(requireStaffArea('staff')),
  wrap(async (_req, res) => {
    const users = await readCollection<User>('users');
    res.json({
      staff: users.filter((user) => user.staffRole || user.role === 'admin').map(publicStaff)
    });
  })
);

router.post(
  '/staff',
  wrap(requireStaffArea('staff')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const admin = res.locals.staff.user as User;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = req.body?.role;
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !isStaffRole(role))
      return res.status(400).json({ message: 'Preencha o nome, um e-mail válido e a função.' });
    const password = gerarSenhaProvisoria();
    const user: User = {
      id: randomUUID(),
      name,
      email,
      password: hashPassword(password),
      // Funcionário não tem loja: entra direto no painel de administração.
      businessId: '',
      createdAt: new Date().toISOString(),
      senhaProvisoria: true,
      staffRole: role,
      createdBy: admin.id
    };
    const created = await mutateCollection<User, boolean>('users', (users) =>
      users.some((item) => item.email === email) ? null : { items: [...users, user], result: true }
    );
    if (!created) return res.status(409).json({ message: 'Já existe uma conta com este e-mail.' });
    await audit(admin, 'funcionário cadastrado', `${email} · ${staffRoleLabel(role)}`);
    res.status(201).json({ staff: publicStaff(user), password });
  })
);

router.put(
  '/staff/:id',
  wrap(requireStaffArea('staff')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const admin = res.locals.staff.user as User;
    const role = req.body?.role;
    if (!isStaffRole(role)) return res.status(400).json({ message: 'Função inválida.' });
    const changed = await mutateCollection<User, User>('users', (users) => {
      const target = users.find((item) => item.id === req.params.id);
      if (!target?.staffRole) return null;
      const next = { ...target, staffRole: role };
      return { items: users.map((item) => (item.id === target.id ? next : item)), result: next };
    });
    if (!changed) return res.status(404).json({ message: 'Funcionário não encontrado.' });
    await audit(admin, 'função alterada', `${changed.email} · ${staffRoleLabel(role)}`);
    res.json({ staff: publicStaff(changed) });
  })
);

/** Remove o funcionário: a conta é apagada e as sessões abertas dele deixam de valer na hora. */
router.delete(
  '/staff/:id',
  wrap(requireStaffArea('staff')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const admin = res.locals.staff.user as User;
    const removed = await mutateCollection<User, User>('users', (users) => {
      const target = users.find((item) => item.id === req.params.id);
      // Administradores saem pela lista ADMIN_EMAILS, não por aqui.
      if (!target?.staffRole || target.role === 'admin') return null;
      return { items: users.filter((item) => item.id !== target.id), result: target };
    });
    if (!removed) return res.status(404).json({ message: 'Funcionário não encontrado.' });
    await audit(admin, 'funcionário removido', removed.email);
    res.json({ removed: true });
  })
);

/* ---------- Chamados das lojas (administrador e atendente) ---------- */

router.get(
  '/support',
  wrap(requireStaffArea('support')),
  wrap(async (_req, res) => {
    res.json({ tickets: await listTickets() });
  })
);

router.post(
  '/support/:id/messages',
  wrap(requireStaffArea('support')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const staff = res.locals.staff.user as User;
    const text = ticketText(req.body?.text);
    if (text.length < 2) return res.status(400).json({ message: 'Escreva a resposta.' });
    try {
      const ticket = await addTicketMessage(String(req.params.id), 'team', staff, text);
      await audit(staff, 'chamado respondido', `#${ticket.number}`);
      res.json({ ticket });
    } catch (error) {
      if (error instanceof TicketError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  })
);

router.put(
  '/support/:id',
  wrap(requireStaffArea('support')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const staff = res.locals.staff.user as User;
    try {
      const ticket = await setTicketStatus(String(req.params.id), req.body?.status);
      await audit(staff, 'situação do chamado', `#${ticket.number} · ${ticket.status}`);
      res.json({ ticket });
    } catch (error) {
      if (error instanceof TicketError) return res.status(error.status).json({ message: error.message });
      throw error;
    }
  })
);

/* ---------- Banco de dados (só leitura) ---------- */

router.get(
  '/database',
  wrap(requireStaffArea('database')),
  wrap(async (_req, res) => {
    const totals = await collectionCounts();
    res.json({
      collections: Object.entries(totals)
        .map(([name, info]) => ({
          name,
          records: info.records,
          size: info.characters,
          hidden: HIDDEN_COLLECTION.test(name)
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    });
  })
);

router.get(
  '/database/:collection',
  wrap(requireStaffArea('database')),
  wrap(async (req: AuthenticatedRequest, res) => {
    const staff = res.locals.staff.user as User;
    const collection = String(req.params.collection);
    if (!/^[\w-]{1,80}$/.test(collection)) return res.status(400).json({ message: 'Coleção inválida.' });
    if (HIDDEN_COLLECTION.test(collection))
      return res.status(403).json({ message: 'Esta coleção guarda só dados de acesso: os registros não aparecem.' });
    const page = Number(req.query.page) || 1;
    const query = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    const records = await readCollection<unknown>(collection);
    await audit(staff, 'consulta ao banco', `${collection}${query ? ` · busca "${query}"` : ''} · página ${page}`);
    res.json({ collection, ...databasePage(collection, records, page, query) });
  })
);

/** O que a equipe fez (só administrador). */
router.get(
  '/audit',
  wrap(requireStaffArea('staff')),
  wrap(async (_req, res) => {
    const entries = await readCollection<{ at: string }>('admin-audit');
    res.json({ entries: entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200) });
  })
);

export default router;
