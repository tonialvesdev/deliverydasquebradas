import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Chamada = { url: string; init?: RequestInit; corpo: Record<string, unknown> | null };
const ambienteOriginal = { ...process.env };
let chamadas: Chamada[];

/** Responde cada URL com a primeira regra que casar; registra tudo o que saiu. */
function internet(regras: [RegExp, (corpo: Record<string, unknown> | null) => Response][]) {
  vi.stubGlobal('fetch', async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada);
    const bruto = init?.body ?? (entrada instanceof Request ? await entrada.clone().text() : undefined);
    const corpo = typeof bruto === 'string' && bruto ? (JSON.parse(bruto) as Record<string, unknown>) : null;
    chamadas.push({ url, init, corpo });
    const regra = regras.find(([padrao]) => padrao.test(url));
    if (!regra) throw new Error(`sem resposta falsa para ${url}`);
    return regra[1](corpo);
  });
}
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
const cabecalho = (chamada: Chamada, nome: string) => new Headers(chamada.init?.headers).get(nome);

async function carregar() {
  vi.resetModules();
  return import('./providers');
}
const conversa = [
  { role: 'user' as const, content: 'Oi' },
  { role: 'assistant' as const, content: 'Olá!' },
  { role: 'user' as const, content: 'Crie uma mensagem' }
];

beforeEach(() => {
  chamadas = [];
  for (const chave of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'BFL_API_KEY'])
    process.env[chave] = `chave-secreta-${chave}`;
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const chave of Object.keys(process.env)) if (!(chave in ambienteOriginal)) delete process.env[chave];
  Object.assign(process.env, ambienteOriginal);
});

describe('IAs de texto', () => {
  it('Claude: pelo SDK, com o contexto da loja em cache', async () => {
    internet([
      [
        /api\.anthropic\.com\/v1\/messages/,
        () =>
          json({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-haiku-5-5',
            content: [{ type: 'text', text: 'Mensagem pronta.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 120, output_tokens: 8 }
          })
      ]
    ]);
    const { generateText } = await carregar();
    const resultado = await generateText(
      { provider: 'anthropic', model: 'claude-haiku-5-5' },
      { system: 'Regras', context: 'Dados da loja', turns: conversa }
    );
    expect(resultado).toEqual({ text: 'Mensagem pronta.', inputTokens: 120, outputTokens: 8 });
    const corpo = chamadas[0].corpo!;
    expect(corpo.model).toBe('claude-haiku-5-5');
    expect(corpo.system).toEqual([
      { type: 'text', text: 'Regras' },
      { type: 'text', text: 'Dados da loja', cache_control: { type: 'ephemeral' } }
    ]);
    expect(corpo.messages).toEqual(conversa);
  });

  it('GPT: POST /v1/responses com instructions e input; lê output_text', async () => {
    internet([
      [
        /api\.openai\.com\/v1\/responses/,
        () =>
          json({
            status: 'completed',
            output: [
              { type: 'reasoning', summary: [] },
              { type: 'message', content: [{ type: 'output_text', text: 'Texto do GPT.' }] }
            ],
            usage: { input_tokens: 50, output_tokens: 5 }
          })
      ]
    ]);
    const { generateText } = await carregar();
    const resultado = await generateText(
      { provider: 'openai', model: 'gpt-6.1-sol' },
      { system: 'Regras', context: 'Dados', turns: conversa, maxTokens: 500 }
    );
    expect(resultado).toEqual({ text: 'Texto do GPT.', inputTokens: 50, outputTokens: 5 });
    expect(cabecalho(chamadas[0], 'authorization')).toBe('Bearer chave-secreta-OPENAI_API_KEY');
    expect(chamadas[0].corpo).toEqual({
      model: 'gpt-6.1-sol',
      instructions: 'Regras\n\nDados',
      input: conversa,
      max_output_tokens: 500
    });
  });

  it('Gemini: generateContent com a chave no cabeçalho; "assistant" vira "model"', async () => {
    internet([
      [
        /generativelanguage\.googleapis\.com/,
        () =>
          json({
            candidates: [{ content: { parts: [{ text: 'Texto ' }, { text: 'do Gemini.' }] }, finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 6 }
          })
      ]
    ]);
    const { generateText } = await carregar();
    const resultado = await generateText(
      { provider: 'google', model: 'gemini-3.8-flash' },
      { system: 'Regras', context: 'Dados', turns: conversa }
    );
    expect(resultado).toEqual({ text: 'Texto do Gemini.', inputTokens: 40, outputTokens: 6 });
    expect(chamadas[0].url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
    );
    expect(cabecalho(chamadas[0], 'x-goog-api-key')).toBe('chave-secreta-GEMINI_API_KEY');
    expect(chamadas[0].url).not.toContain('chave');
    expect((chamadas[0].corpo!.contents as { role: string }[]).map((item) => item.role)).toEqual([
      'user',
      'model',
      'user'
    ]);
    expect(chamadas[0].corpo!.systemInstruction).toEqual({ parts: [{ text: 'Regras\n\nDados' }] });
  });

  it('DeepSeek: /chat/completions no formato OpenAI, com o sistema primeiro', async () => {
    internet([
      [
        /api\.deepseek\.com\/chat\/completions/,
        () =>
          json({
            choices: [{ message: { role: 'assistant', content: 'Análise do DeepSeek.' } }],
            usage: { prompt_tokens: 70, completion_tokens: 9 }
          })
      ]
    ]);
    const { generateText } = await carregar();
    const resultado = await generateText(
      { provider: 'deepseek', model: 'deepseek-v4-pro' },
      { system: 'Regras', context: 'Dados', turns: conversa }
    );
    expect(resultado).toEqual({ text: 'Análise do DeepSeek.', inputTokens: 70, outputTokens: 9 });
    expect(chamadas[0].corpo).toMatchObject({
      model: 'deepseek-v4-pro',
      stream: false,
      messages: [{ role: 'system', content: 'Regras\n\nDados' }, ...conversa]
    });
  });

  it('sem chave avisa qual falta; erro do fornecedor vira mensagem sem a chave', async () => {
    delete process.env.DEEPSEEK_API_KEY;
    internet([[/api\.openai\.com/, () => json({ error: { message: 'Incorrect API key provided' } }, 401)]]);
    const { generateText, AiNotConfiguredError, AiProviderError } = await carregar();
    const semChave = generateText(
      { provider: 'deepseek', model: 'deepseek-v4-pro' },
      { system: '', context: '', turns: conversa }
    );
    await expect(semChave).rejects.toBeInstanceOf(AiNotConfiguredError);
    await expect(semChave).rejects.toThrow('falta DEEPSEEK_API_KEY');
    const erro = await generateText(
      { provider: 'openai', model: 'x' },
      { system: '', context: '', turns: conversa }
    ).catch((error: Error) => error);
    expect(erro).toBeInstanceOf(AiProviderError);
    expect((erro as Error).message).toBe('GPT (OpenAI): erro 401 — Incorrect API key provided.');
    expect((erro as Error).message).not.toContain('chave-secreta');
  });
});

describe('IAs de imagem', () => {
  it('GPT Image: /v1/images/generations no tamanho do formato; devolve a imagem pronta', async () => {
    internet([[/api\.openai\.com\/v1\/images\/generations/, () => json({ data: [{ b64_json: 'QUJD' }] })]]);
    const { generateImage } = await carregar();
    const imagem = await generateImage({ engine: 'gpt', prompt: 'Pizza com o preço R$ 49,90', format: 'story' });
    expect(imagem).toEqual({ dataUrl: 'data:image/jpeg;base64,QUJD', engine: 'gpt', model: 'gpt-image-2.5-sunburst' });
    expect(chamadas[0].corpo).toMatchObject({
      model: 'gpt-image-2.5-sunburst',
      size: '1024x1536',
      output_format: 'jpeg'
    });
  });

  it('FLUX: pede, consulta até ficar pronta e baixa a imagem (só de endereços bfl.ai)', async () => {
    let consultas = 0;
    internet([
      [
        /api\.bfl\.ai\/v1\/flux-2-pro$/,
        () => json({ id: 'x1', polling_url: 'https://api.us.bfl.ai/v1/get_result?id=x1' })
      ],
      [
        /get_result/,
        () =>
          json(
            ++consultas < 2
              ? { status: 'Pending' }
              : { status: 'Ready', result: { sample: 'https://delivery-us1.bfl.ai/results/x1/sample.jpeg?sig=1' } }
          )
      ],
      [/delivery-us1\.bfl\.ai/, () => new Response(Buffer.from('JPEG'), { headers: { 'content-type': 'image/jpeg' } })]
    ]);
    const { generateImage } = await carregar();
    const imagem = await generateImage({ engine: 'flux', prompt: 'Pizza na tábua, luz natural', format: 'square' }, 1);
    expect(imagem.dataUrl).toBe(`data:image/jpeg;base64,${Buffer.from('JPEG').toString('base64')}`);
    expect(chamadas[0].corpo).toEqual({ prompt: 'Pizza na tábua, luz natural', width: 1024, height: 1024 });
    expect(cabecalho(chamadas[0], 'x-key')).toBe('chave-secreta-BFL_API_KEY');
    expect(consultas).toBe(2);
  });

  it('FLUX: endereço de consulta fora do domínio bfl.ai é recusado (não seguimos link estranho)', async () => {
    internet([[/api\.bfl\.ai/, () => json({ id: 'x1', polling_url: 'https://site-estranho.com/roubar-chave' })]]);
    const { generateImage } = await carregar();
    await expect(generateImage({ engine: 'flux', prompt: 'Pizza na tábua', format: 'square' }, 1)).rejects.toThrow(
      'endereço de consulta inválido'
    );
    expect(chamadas.some((chamada) => chamada.url.includes('site-estranho'))).toBe(false);
  });
});
