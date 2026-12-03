import { describe, expect, it } from 'vitest';
import { databasePage, maskRecord } from './bancoConsulta';
import { errorSourcesFor, staffAreas } from '../../src/config/equipeInterna';
import { novidadesPendentes, type Novidade } from '../../src/config/novidades';

describe('consulta ao banco: máscara', () => {
  it('esconde segredos e dados pessoais, mantém o resto', () => {
    const masked = maskRecord(
      {
        id: '963159a2-0488-4b31-9058-a558f23b0001',
        businessId: '048f0236-3e0d-406f-8b3f-54cf491e5974',
        createdAt: '2026-11-23T17:03:33.022Z',
        email: 'maria.souza@gmail.com',
        password: 'scrypt$abc',
        customerPhone: '+55 (11) 98765-4321',
        customerName: 'Maria Souza',
        address: { street: 'Rua A', number: '10', cep: '01000-000' },
        orderNumber: 42,
        total: 59.9,
        acceptingOrders: true,
        publicToken: 'abc123',
        pix: { enabled: true, key: '123.456.789-09' },
        note: 'Ligar no 11 91234-5678 ou maria@x.com',
        logo: 'data:image/png;base64,AAAA',
        paused: { '5511987654321': '2026-11-23T10:00:00Z' }
      },
      'storefront-orders'
    ) as Record<string, any>;
    expect(masked.id).toBe('963159a2-0488-4b31-9058-a558f23b0001');
    expect(masked.businessId).toBe('048f0236-3e0d-406f-8b3f-54cf491e5974');
    expect(masked.createdAt).toBe('2026-11-23T17:03:33.022Z');
    expect(masked.email).toBe('ma****@gmail.com');
    expect(masked.password).toBe('[oculto]');
    expect(masked.publicToken).toBe('[oculto]');
    expect(masked.customerPhone).toBe('••••4321');
    expect(masked.customerName).toBe('M•••');
    expect(masked.address).toBe('•••');
    expect(masked.orderNumber).toBe(42);
    expect(masked.total).toBe(59.9);
    expect(masked.acceptingOrders).toBe(true);
    expect(masked.pix.key).toBe('••••8909');
    expect(masked.note).not.toMatch(/91234-5678|maria@x\.com/);
    expect(masked.logo).toBe('[arquivo image/png]');
    expect(Object.keys(masked.paused)[0]).toBe('••••4321');
  });

  it('texto das conversas vira só o tamanho', () => {
    const masked = maskRecord({ text: 'Oi, quero uma pizza' }, 'whatsapp-messages') as { text: string };
    expect(masked.text).toBe('[mensagem · 19 caracteres]');
  });

  it('página do mais novo para o mais antigo', () => {
    const records = Array.from({ length: 30 }, (_, index) => ({ id: String(index) }));
    const first = databasePage('x', records, 1, '');
    expect(first.pages).toBe(2);
    expect((first.records[0] as { id: string }).id).toBe('29');
  });
});

describe('funções da equipe interna', () => {
  it('administrador tem tudo; cada função só a sua parte', () => {
    expect(staffAreas({ role: 'admin' })).toContain('staff');
    expect(staffAreas({ staffRole: 'attendant' })).toEqual(['stores', 'support', 'couriers']);
    expect(errorSourcesFor(staffAreas({ staffRole: 'frontend' }))).toEqual(['client', 'desktop']);
    expect(errorSourcesFor(staffAreas({ staffRole: 'backend' }))).toEqual(['server']);
    expect(staffAreas({ role: 'user' })).toEqual([]);
  });
});

describe('novidades', () => {
  const notas: Novidade[] = [
    { id: '2026-12-01-1', date: '2026-12-01', title: 'b', items: [] },
    { id: '2026-11-23-1', date: '2026-11-23', title: 'a', items: [] }
  ];
  it('mostra só as notas não vistas e de depois da criação da conta', () => {
    expect(novidadesPendentes(null, '2026-10-01T10:00:00Z', notas).map((n) => n.id)).toEqual([
      '2026-12-01-1',
      '2026-11-23-1'
    ]);
    expect(novidadesPendentes('2026-11-23-1', '2026-10-01T10:00:00Z', notas).map((n) => n.id)).toEqual([
      '2026-12-01-1'
    ]);
    // Conta criada depois da nota: não vê o histórico.
    expect(novidadesPendentes(null, '2026-11-25T10:00:00Z', notas).map((n) => n.id)).toEqual(['2026-12-01-1']);
  });
});
