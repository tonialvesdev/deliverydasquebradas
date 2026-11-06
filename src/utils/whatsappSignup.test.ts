import { describe, expect, it } from 'vitest';
import { readSignupEvent } from './whatsappSignup';

const META = 'https://www.facebook.com';
const evento = (event: string, data: Record<string, unknown> = {}) => ({ type: 'WA_EMBEDDED_SIGNUP', event, data });
const dados = { phone_number_id: '111', waba_id: '222' };

describe('resposta do cadastro da Meta', () => {
  it.each(['FINISH', 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING', 'FINISH_GRANT_ONLY_API_ACCESS'])(
    '%s com número conclui a conexão',
    (nome) => {
      expect(readSignupEvent(META, evento(nome, dados))).toEqual({ kind: 'done', session: dados });
    }
  );

  it('aceita a mensagem em texto, como a Meta costuma enviar', () => {
    expect(readSignupEvent(META, JSON.stringify(evento('FINISH', dados)))).toMatchObject({ kind: 'done' });
  });

  it('terminar sem número explica o que fazer, em vez de deixar a tela esperando', () => {
    expect(readSignupEvent(META, evento('FINISH_ONLY_WABA', { waba_id: '222' }))).toMatchObject({ kind: 'failed' });
  });

  it('cancelamento e erro da Meta aparecem para quem está conectando', () => {
    expect(readSignupEvent(META, evento('CANCEL', { current_step: 'x' }))).toMatchObject({ kind: 'failed' });
    expect(readSignupEvent(META, evento('ERROR', { error_message: 'Número inválido' }))).toEqual({
      kind: 'failed',
      message: 'A Meta informou um erro: Número inválido'
    });
  });

  it('aceita os endereços da Meta', () => {
    for (const origem of ['https://facebook.com', 'https://web.facebook.com', 'https://business.facebook.com'])
      expect(readSignupEvent(origem, evento('FINISH', dados))).toMatchObject({ kind: 'done' });
  });

  it('ignora mensagem de outro site, mesmo com nome parecido', () => {
    for (const origem of [
      'https://evilfacebook.com',
      'http://www.facebook.com',
      'https://facebook.com.evil.io',
      'lixo'
    ])
      expect(readSignupEvent(origem, evento('FINISH', dados))).toBeNull();
  });

  it('ignora o que não é do cadastro', () => {
    expect(readSignupEvent(META, 'não é json')).toBeNull();
    expect(readSignupEvent(META, { type: 'outro', event: 'FINISH' })).toBeNull();
    expect(readSignupEvent(META, null)).toBeNull();
    expect(readSignupEvent(META, evento('PASSO_DESCONHECIDO', dados))).toBeNull();
  });
});
