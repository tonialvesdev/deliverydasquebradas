import { describe, expect, it } from 'vitest';
import {
  chavePixValida,
  cpfValido,
  documentosExigidos,
  idade,
  normalizarBairros,
  oQueFalta,
  placaValida,
  documentosVencendo,
  pixNoProprioCpf,
  podeEditar,
  podeRenovar,
  problemaDaAcao,
  temDocumentoVencido,
  telefoneValido,
  VERSAO_TERMO,
  type EntregadorRede
} from './redeEntregadores';

const base = (mudancas: Partial<EntregadorRede> = {}): EntregadorRede => ({
  id: 'e1',
  nome: 'Caio Ribeiro',
  telefone: '21988887777',
  cpf: '52998224725',
  nascimento: '1995-04-10',
  cidade: 'Rio de Janeiro',
  uf: 'RJ',
  veiculo: 'moto',
  placa: 'ABC1D23',
  cnhEar: true,
  bairros: ['Curicica'],
  dias: [1, 2, 3],
  turnos: ['noite'],
  pix: { tipo: 'cpf', chave: '52998224725' },
  termo: { versao: VERSAO_TERMO, aceitoEm: '2026-12-02T10:00:00Z' },
  documentos: [
    { tipo: 'cnh', arquivo: 'a', enviadoEm: '2026-12-02T10:00:00Z', situacao: 'enviado' },
    { tipo: 'crlv', arquivo: 'd', enviadoEm: '2026-12-02T10:00:00Z', situacao: 'enviado' },
    { tipo: 'antecedentes', arquivo: 'e', enviadoEm: '2026-12-02T10:00:00Z', situacao: 'enviado' },
    { tipo: 'selfie', arquivo: 'b', enviadoEm: '2026-12-02T10:00:00Z', situacao: 'enviado' }
  ],
  situacao: 'rascunho',
  historico: [],
  criadoEm: '2026-12-02T09:00:00Z',
  atualizadoEm: '2026-12-02T09:00:00Z',
  ...mudancas
});

describe('regras do cadastro do entregador da rede', () => {
  it('valida CPF pelos dígitos', () => {
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('529.982.247-24')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(cpfValido('123')).toBe(false);
  });

  it('aceita só celular com DDD', () => {
    expect(telefoneValido('(21) 98888-7777')).toBe('21988887777');
    expect(telefoneValido('+55 21 98888-7777')).toBe('21988887777');
    expect(telefoneValido('21 3333-4444')).toBeNull();
    expect(telefoneValido('988887777')).toBeNull();
  });

  it('calcula a idade no dia', () => {
    expect(idade('2008-12-03', '2026-12-02')).toBe(17);
    expect(idade('2008-12-02', '2026-12-02')).toBe(18);
    expect(idade('data ruim', '2026-12-02')).toBeNaN();
  });

  it('aceita placa antiga e Mercosul', () => {
    expect(placaValida('abc-1234')).toBe('ABC1234');
    expect(placaValida('ABC1D23')).toBe('ABC1D23');
    expect(placaValida('AB12345')).toBeNull();
  });

  it('confere a chave Pix pelo tipo', () => {
    expect(chavePixValida('cpf', '529.982.247-25')).toBe('52998224725');
    expect(chavePixValida('telefone', '(21) 98888-7777')).toBe('21988887777');
    expect(chavePixValida('email', 'Caio@Email.com')).toBe('caio@email.com');
    expect(chavePixValida('email', 'caio@')).toBeNull();
    expect(chavePixValida('aleatoria', '123e4567-e89b-12d3-a456-426614174000')).toBe(
      '123e4567-e89b-12d3-a456-426614174000'
    );
    expect(chavePixValida('aleatoria', 'qualquer')).toBeNull();
  });

  it('documentos por veículo: CNH e CRLV para moto e carro; documento com foto para bicicleta e a pé; antecedentes para todos', () => {
    expect(documentosExigidos('moto')).toEqual(['cnh', 'crlv', 'antecedentes', 'selfie']);
    expect(documentosExigidos('carro')).toEqual(['cnh', 'crlv', 'antecedentes', 'selfie']);
    expect(documentosExigidos('bike')).toEqual(['documento_foto', 'antecedentes', 'selfie']);
    expect(documentosExigidos('pe')).toEqual(['documento_foto', 'antecedentes', 'selfie']);
    expect(documentosExigidos(undefined)).toEqual([]);
  });

  it('bairros sem repetidos nem espaços', () => {
    expect(normalizarBairros(['  Curicica ', 'curicica', 'Taquara', '', 'Jacarepaguá', 'JACAREPAGUA'])).toEqual([
      'Curicica',
      'Taquara',
      'Jacarepaguá'
    ]);
  });

  it('cadastro completo não tem pendências', () => {
    expect(oQueFalta(base())).toEqual([]);
  });

  it('lista o que falta, etapa por etapa', () => {
    const falta = oQueFalta(
      base({
        cidade: '',
        placa: undefined,
        cnhEar: false,
        bairros: [],
        pix: undefined,
        termo: undefined,
        documentos: []
      })
    );
    expect(falta.map((item) => item.etapa)).toEqual([
      'dados',
      'veiculo',
      'veiculo',
      'atuacao',
      'documentos',
      'documentos',
      'documentos',
      'documentos',
      'pix',
      'termo'
    ]);
  });

  it('bicicleta não pede placa nem CNH', () => {
    const bike = base({
      veiculo: 'bike',
      placa: undefined,
      cnhEar: false,
      documentos: [
        { tipo: 'documento_foto', arquivo: 'a', enviadoEm: '', situacao: 'enviado' },
        { tipo: 'antecedentes', arquivo: 'e', enviadoEm: '', situacao: 'enviado' },
        { tipo: 'selfie', arquivo: 'b', enviadoEm: '', situacao: 'enviado' }
      ]
    });
    expect(oQueFalta(bike)).toEqual([]);
  });

  it('documento reprovado precisa ser reenviado; o reenvio mais novo vale', () => {
    const reprovado = base({
      documentos: [
        { tipo: 'cnh', arquivo: 'a', enviadoEm: '', situacao: 'reprovado', motivo: 'Ilegível' },
        { tipo: 'crlv', arquivo: 'd', enviadoEm: '', situacao: 'aprovado' },
        { tipo: 'antecedentes', arquivo: 'e', enviadoEm: '', situacao: 'aprovado' },
        { tipo: 'selfie', arquivo: 'b', enviadoEm: '', situacao: 'aprovado' }
      ]
    });
    expect(oQueFalta(reprovado)).toEqual([{ etapa: 'documentos', texto: expect.stringContaining('Envie de novo') }]);
    const reenviado = {
      ...reprovado,
      documentos: [
        ...reprovado.documentos,
        { tipo: 'cnh' as const, arquivo: 'c', enviadoEm: '', situacao: 'enviado' as const }
      ]
    };
    expect(oQueFalta(reenviado)).toEqual([]);
  });

  it('termo de versão antiga precisa ser aceito de novo', () => {
    expect(oQueFalta(base({ termo: { versao: '2020-01-01', aceitoEm: '' } }))).toEqual([
      { etapa: 'termo', texto: 'Leia e aceite o termo.' }
    ]);
  });

  it('o entregador só edita antes de enviar ou quando a Central pede correção', () => {
    expect(podeEditar('rascunho')).toBe(true);
    expect(podeEditar('pendente')).toBe(true);
    expect(podeEditar('em_analise')).toBe(false);
    expect(podeEditar('aprovado')).toBe(false);
  });

  it('a Central só aprova com os documentos conferidos', () => {
    const emAnalise = base({ situacao: 'em_analise' });
    expect(problemaDaAcao(emAnalise, 'aprovar')).toMatch(/Confira e aprove antes/);
    const conferido = {
      ...emAnalise,
      documentos: emAnalise.documentos.map((documento) => ({ ...documento, situacao: 'aprovado' as const }))
    };
    expect(problemaDaAcao(conferido, 'aprovar')).toBeNull();
  });

  it('recusar, suspender e pedir correção exigem motivo; cada ação parte da situação certa', () => {
    const emAnalise = base({ situacao: 'em_analise' });
    expect(problemaDaAcao(emAnalise, 'recusar', '')).toMatch(/motivo/);
    expect(problemaDaAcao(emAnalise, 'recusar', 'Documento de outra pessoa')).toBeNull();
    expect(problemaDaAcao(emAnalise, 'suspender', 'Reclamações')).toMatch(/Não dá para suspender/);
    expect(problemaDaAcao(base({ situacao: 'aprovado' }), 'suspender', 'Reclamações de clientes')).toBeNull();
    expect(problemaDaAcao(base({ situacao: 'suspenso' }), 'reativar')).toBeNull();
    expect(problemaDaAcao(emAnalise, 'pedir_correcao', '')).toMatch(/motivo/);
    expect(problemaDaAcao(emAnalise, 'pedir_correcao', 'A selfie está escura')).toBeNull();
  });
});

describe('documentos que vencem, Pix e renovação', () => {
  const aprovado = (validoAte: string) =>
    base({
      situacao: 'aprovado',
      documentos: [
        { tipo: 'cnh', arquivo: 'a', enviadoEm: '', situacao: 'aprovado', validoAte },
        { tipo: 'crlv', arquivo: 'd', enviadoEm: '', situacao: 'aprovado', validoAte: '2027-12-31' },
        { tipo: 'antecedentes', arquivo: 'e', enviadoEm: '', situacao: 'aprovado', validoAte: '2027-06-30' },
        { tipo: 'selfie', arquivo: 'b', enviadoEm: '', situacao: 'aprovado' }
      ]
    });

  it('avisa 15 dias antes e bloqueia depois de vencer; o novo só vale depois de aprovado', () => {
    expect(documentosVencendo(aprovado('2026-12-15'), '2026-12-04')).toEqual([
      { tipo: 'cnh', validoAte: '2026-12-15', situacao: 'vencendo' }
    ]);
    expect(temDocumentoVencido(aprovado('2026-12-15'), '2026-12-04')).toBe(false);
    const vencido = aprovado('2026-12-01');
    expect(temDocumentoVencido(vencido, '2026-12-04')).toBe(true);
    const reenviado = {
      ...vencido,
      documentos: [...vencido.documentos, { tipo: 'cnh' as const, arquivo: 'n', enviadoEm: '', situacao: 'enviado' as const }]
    };
    expect(temDocumentoVencido(reenviado, '2026-12-04')).toBe(true);
    expect(podeRenovar(reenviado, 'cnh')).toBe(true);
    expect(podeRenovar(reenviado, 'selfie')).toBe(false);
  });

  it('a chave Pix precisa ser o CPF do próprio entregador', () => {
    expect(pixNoProprioCpf(base())).toBe(true);
    expect(pixNoProprioCpf(base({ pix: { tipo: 'telefone', chave: '21988887777' } }))).toBe(false);
    expect(oQueFalta(base({ pix: { tipo: 'cpf', chave: '11144477735' } }))).toEqual([
      { etapa: 'pix', texto: expect.stringContaining('seu CPF') }
    ]);
  });
});
