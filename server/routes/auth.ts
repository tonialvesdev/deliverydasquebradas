import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Business, User } from '../../src/types';
import { mutateCollection, readCollection, writeCollection } from '../database/jsonRepository';
import { createSession } from '../auth/session';
import { hashPassword, passwordNeedsUpgrade, verifyPassword } from '../auth/password';
import { wrap } from '../utils/asyncHandler';

const router = Router();
const now = () => new Date().toISOString();
const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const publicUser = (user: User) => ({ id: user.id, name: user.name, email: user.email, businessId: user.businessId, createdAt: user.createdAt, role: user.role, avatarUrl: user.avatarUrl });

router.post(
  '/register',
  wrap(async (req, res) => {
    const { name, email, password, businessName } = req.body ?? {};
    const normalizedEmail = clean(email).toLowerCase();

    if (![name, normalizedEmail, password, businessName].every(clean) || !normalizedEmail.includes('@') || String(password).length < 6) {
      return res.status(400).json({ message: 'Preencha nome, email válido, senha de 6 caracteres e estabelecimento.' });
    }

    const businessId = randomUUID();
    const user: User = { id: randomUUID(), name: clean(name), email: normalizedEmail, password: hashPassword(String(password)), businessId, createdAt: now() };
    const business: Business = {
      id: businessId,
      userId: user.id,
      name: clean(businessName),
      segment: '',
      city: '',
      state: '',
      description: '',
      averageTicket: 0,
      monthlyRevenue: 0,
      monthlyOrders: 0,
      monthlyAdsInvestment: 0,
      mainSalesChannel: '',
      secondarySalesChannels: [],
      instagram: '',
      whatsapp: '',
      website: '',
      goal: '',
      createdAt: now(),
      updatedAt: now()
    };

    // A checagem de email duplicado faz parte da seção crítica: dois cadastros
    // simultâneos com o mesmo email não podem passar os dois pela verificação.
    const created = await mutateCollection<User, boolean>('users', (users) => {
      if (users.some((item) => item.email === normalizedEmail)) return null;
      return { items: [...users, user], result: true };
    });

    if (!created) return res.status(409).json({ message: 'Este email já está em uso.' });

    const businesses = await readCollection<Business>('businesses');
    await writeCollection('businesses', [...businesses, business]);

    res.status(201).json({ user: publicUser(user), business, token: createSession(user.id) });
  })
);

router.post(
  '/login',
  wrap(async (req, res) => {
    const email = clean(req.body?.email).toLowerCase();
    const password = req.body?.password;
    const user = (await readCollection<User>('users')).find((item) => item.email === email);
    if (!user || !verifyPassword(String(password ?? ''), user.password)) return res.status(401).json({ message: 'Email ou senha inválidos.' });
    if (passwordNeedsUpgrade(user.password)) {
      await mutateCollection<User, undefined>('users', (users) => ({
        items: users.map((item) => item.id === user.id ? { ...item, password: hashPassword(String(password)) } : item),
        result: undefined
      }));
    }
    res.json({ user: publicUser(user), token: createSession(user.id) });
  })
);

export default router;
