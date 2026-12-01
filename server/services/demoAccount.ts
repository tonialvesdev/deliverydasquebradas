import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Business, MenuProduct, Subscription, User } from '../../src/types';
import { defaultDataDirectoryPath, mutateCollection, readCollection } from '../database/repository';
import { hashPassword } from '../auth/password';

/**
 * Conta de demonstração.
 *
 * Fica em `data/demo-account.json` (versionado, sem dados de cliente) e é
 * garantida no primeiro boot do servidor. Assim o ambiente de apresentação
 * sempre tem um login que funciona, mesmo depois de restaurar os dados.
 *
 * DESATIVAR_DEMO=1 desliga esse provisionamento.
 */

/**
 * A senha da demonstração está no repositório: num servidor público ela daria
 * acesso a qualquer um. Por isso, em produção a conta só é criada com HABILITAR_DEMO=1 ou com
 * DELIVERYDQ_DEMO_SEED_FILE. O instalador não traz nem um nem outro: a instalação nasce sem ela.
 */
export function demoEnabled() {
  if (process.env.DESATIVAR_DEMO === '1') return false;
  if (process.env.NODE_ENV !== 'production') return true;
  return Boolean(process.env.DELIVERYDQ_DEMO_SEED_FILE) || process.env.HABILITAR_DEMO === '1';
}
const seedFile = path.resolve(
  process.env.DELIVERYDQ_DEMO_SEED_FILE || path.join(defaultDataDirectoryPath, 'demo-account.json')
);

interface DemoSeed {
  userName: string;
  email: string;
  password: string;
  business: Omit<Business, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;
}

function readSeed(): DemoSeed | null {
  if (!existsSync(seedFile)) return null;
  try {
    const parsed = JSON.parse(readFileSync(seedFile, 'utf8')) as DemoSeed;
    if (!parsed?.email || !parsed?.password || !parsed?.business) return null;
    return parsed;
  } catch (error) {
    console.warn('[deliverydq] data/demo-account.json inválido:', (error as Error).message);
    return null;
  }
}

/** Credenciais da demonstração em uso (o email pode vir de DEMO_EMAIL). */
export function demoCredentials() {
  if (!demoEnabled()) return null;
  const seed = readSeed();
  if (!seed) return null;
  return { email: (process.env.DEMO_EMAIL || seed.email).trim().toLowerCase(), password: seed.password };
}

/**
 * A conta é a de demonstração? A senha dela é pública e compartilhada por quem apresenta
 * o sistema, então ela não usa verificação em duas etapas: quem ligasse a 2FA trancaria
 * a demonstração para todo mundo (e a proteção seria só aparente).
 */
export function isDemoEmail(email: string) {
  return demoCredentials()?.email === email.trim().toLowerCase();
}

const isLoopback = (address: string | undefined) => /^(127\.|::1$|::ffff:127\.)/.test(address ?? '');

/**
 * No app desktop liberado para a rede da loja, a senha da demonstração (que é pública)
 * só entra no próprio computador: um celular no mesmo Wi-Fi não acessa a conta.
 */
export function demoLoginBlocked(email: string, remoteAddress: string | undefined) {
  if (process.env.DELIVERYDQ_DEMO_SOMENTE_LOCAL !== '1' || isLoopback(remoteAddress)) return false;
  return demoCredentials()?.email === email;
}

/** Foto de cada produto da demonstração (arquivos em public/exemplos-cardapio, CC0 ou domínio público). */
const DEMO_PHOTOS: Record<string, string> = {
  'frango-catupiry': 'pizza-frango',
  'combo-casal': 'combo-casal',
  'pizza-calabresa': 'pizza-calabresa',
  'frango-especial': 'pizza-especial',
  'suco-natural': 'suco'
};

/** Foto de exemplo como data URL, lida da pasta do site já compilado (ou de public/, em desenvolvimento). */
function examplePhoto(file: string) {
  const folders = [process.env.DELIVERYDQ_WEB_DIR, 'dist', 'public'].filter((folder): folder is string =>
    Boolean(folder)
  );
  for (const folder of folders) {
    const candidate = path.resolve(folder, 'exemplos-cardapio', `${file}.webp`);
    if (existsSync(candidate)) return `data:image/webp;base64,${readFileSync(candidate).toString('base64')}`;
  }
  return undefined;
}

const DEMO_PRODUCTS: Omit<MenuProduct, 'businessId'>[] = [
  {
    id: 'frango-catupiry',
    name: 'Frango C/Catupiry',
    description: '',
    category: 'Pizzas tradicionais',
    price: 46.9,
    available: true
  },
  {
    id: 'combo-casal',
    name: 'Combo casal',
    description: 'Pizza média, bebida e acompanhamento',
    category: 'Combos',
    price: 74.9,
    available: true
  },
  {
    id: 'pizza-calabresa',
    name: 'Pizza Calabresa',
    description: 'Calabresa, cebola e azeitonas',
    category: 'Pizzas tradicionais',
    price: 49.9,
    available: true
  },
  {
    id: 'frango-especial',
    name: 'Frango especial',
    description: 'Frango, catupiry e milho',
    category: 'Pizzas especiais',
    price: 59.9,
    available: true
  },
  {
    id: 'suco-natural',
    name: 'Suco natural',
    description: 'Laranja, limão ou maracujá',
    category: 'Bebidas',
    price: 11.9,
    available: false
  }
];

/** Garante usuário, negócio, cardápio de exemplo e plano CRM AI da demonstração. */
export async function ensureDemoAccount(): Promise<void> {
  if (!demoEnabled()) return;
  const seed = readSeed();
  if (!seed) return;

  const email = (process.env.DEMO_EMAIL || seed.email).trim().toLowerCase();
  const now = () => new Date().toISOString();

  const users = await readCollection<User>('users');
  const existente = users.find((user) => user.email === email);
  let demoUser = existente;

  if (!demoUser) {
    const userId = randomUUID();
    const businessId = randomUUID();
    // A senha conhecida da demonstração existe no seed para permitir o primeiro
    // acesso, mas nunca é gravada em texto puro na base local do computador.
    const user: User = {
      id: userId,
      name: seed.userName,
      email,
      password: hashPassword(seed.password),
      businessId,
      createdAt: now()
    };
    const business: Business = { ...seed.business, id: businessId, userId, createdAt: now(), updatedAt: now() };

    // A checagem de duplicidade acontece dentro da seção crítica da coleção de usuários.
    const criado = await mutateCollection<User, boolean>('users', (atual) => {
      if (atual.some((item) => item.email === email)) return null;
      return { items: [...atual, user], result: true };
    });

    if (criado) {
      await mutateCollection<Business, true>('businesses', (businesses) => ({
        items: [...businesses, business],
        result: true
      }));
      demoUser = user;
    } else {
      demoUser = (await readCollection<User>('users')).find((item) => item.email === email);
    }
  }

  if (!demoUser) return;
  const demoBusinessId = demoUser.businessId;
  // Só a demonstração ganha cardápio de exemplo; contas reais começam vazias.
  await mutateCollection<MenuProduct, undefined>('menu-products', (items) =>
    items.some((item) => item.businessId === demoBusinessId)
      ? null
      : {
          items: [...items, ...DEMO_PRODUCTS.map((product) => ({ ...product, businessId: demoBusinessId }))],
          result: undefined
        }
  );
  // Fotos de exemplo (domínio público) nos produtos da demonstração que ainda estão sem foto.
  const photos = new Map(
    Object.entries(DEMO_PHOTOS)
      .map(([id, file]) => [id, examplePhoto(file)] as const)
      .filter((entry): entry is readonly [string, string] => Boolean(entry[1]))
  );
  if (photos.size)
    await mutateCollection<MenuProduct, undefined>('menu-products', (items) => {
      const missing = items.some((item) => item.businessId === demoBusinessId && !item.image && photos.has(item.id));
      if (!missing) return null;
      return {
        items: items.map((item) =>
          item.businessId === demoBusinessId && !item.image && photos.has(item.id)
            ? { ...item, image: photos.get(item.id) }
            : item
        ),
        result: undefined
      };
    });
  await mutateCollection<Subscription, undefined>('subscriptions', (items) => {
    const index = items.findIndex((item) => item.userId === demoUser!.id && item.planId === 'crm_ai');
    const base: Subscription = {
      id: index >= 0 ? items[index].id : `demo-crm-ai-${demoUser!.id}`,
      userId: demoUser!.id,
      planId: 'crm_ai',
      status: 'active',
      createdAt: index >= 0 ? items[index].createdAt : now(),
      updatedAt: now()
    };
    if (index < 0) return { items: [...items, base], result: undefined };
    const next = [...items];
    next[index] = base;
    return { items: next, result: undefined };
  });
  console.log(`[deliverydq] conta de demonstração pronta: ${email}`);
}
