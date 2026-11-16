import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_AUDIO_BYTES, transcribeAudio, transcriptionKeywords, transcriptionReady } from './transcricao';

const ambienteOriginal = { ...process.env };
afterEach(() => {
  vi.unstubAllGlobals();
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

const audio = { bytes: new Uint8Array([1, 2, 3]), mimeType: 'audio/ogg; codecs=opus' };

describe('transcrição de áudio', () => {
  it('só fica pronta com a chave da OpenAI', () => {
    delete process.env.OPENAI_API_KEY;
    expect(transcriptionReady()).toBe(false);
    process.env.OPENAI_API_KEY = 'chave';
    expect(transcriptionReady()).toBe(true);
  });

  it('palavras de dica: sem repetição, sem quebra de linha nem < >, com limite', () => {
    expect(transcriptionKeywords(['Pizza  Calabresa', 'pizza calabresa', 'X<tudo>\nduplo', ' '])).toEqual([
      'Pizza Calabresa',
      'X tudo duplo'
    ]);
    expect(transcriptionKeywords(Array.from({ length: 100 }, (_, i) => `Item ${i}`))).toHaveLength(60);
  });

  it('manda o áudio em português com o cardápio como dica e devolve o texto limpo', async () => {
    process.env.OPENAI_API_KEY = 'chave-secreta';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ text: '  quero   uma pizza \n' })));
    vi.stubGlobal('fetch', fetchMock);
    expect(await transcribeAudio(audio, { keywords: ['Calabresa', 'Açaí'] })).toBe('quero uma pizza');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(init.headers).toEqual({ Authorization: 'Bearer chave-secreta' });
    const form = init.body as FormData;
    expect(form.get('model')).toBe('gpt-transcribe');
    expect(form.getAll('languages[]')).toEqual(['pt']);
    expect(form.getAll('keywords[]')).toEqual(['Calabresa', 'Açaí']);
    expect((form.get('file') as File).name).toBe('audio.ogg');
    expect((form.get('file') as File).type).toBe('audio/ogg');
  });

  it('o modelo pode ser trocado pela variável OPENAI_TRANSCRIBE_MODEL', async () => {
    process.env.OPENAI_API_KEY = 'chave';
    process.env.OPENAI_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ text: 'oi' })));
    vi.stubGlobal('fetch', fetchMock);
    await transcribeAudio(audio);
    expect((fetchMock.mock.calls[0][1].body as FormData).get('model')).toBe('gpt-4o-mini-transcribe');
  });

  it('erro da OpenAI vira mensagem sem a chave', async () => {
    process.env.OPENAI_API_KEY = 'chave-secreta';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'Invalid file' } }), { status: 400 }))
    );
    const erro = await transcribeAudio(audio).catch((error: Error) => error);
    expect(String(erro)).toContain('erro 400 — Invalid file');
    expect(String(erro)).not.toContain('chave-secreta');
  });

  it('sem chave ou com áudio grande demais, nem chama a OpenAI', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    delete process.env.OPENAI_API_KEY;
    await expect(transcribeAudio(audio)).rejects.toThrow('OPENAI_API_KEY');
    process.env.OPENAI_API_KEY = 'chave';
    await expect(
      transcribeAudio({ bytes: new Uint8Array(MAX_AUDIO_BYTES + 1), mimeType: 'audio/ogg' })
    ).rejects.toThrow('grande demais');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
