/**
 * Entregadores da rede do Delivery das Quebradas: regras do cadastro e da verificação, as mesmas no app do entregador,
 * na Central e no servidor. Não tem nada a ver com os motoboys próprios de cada loja (`Courier`).
 */

export type VeiculoRede = 'moto' | 'carro' | 'bike' | 'pe';
export type SituacaoRede = 'rascunho' | 'em_analise' | 'pendente' | 'aprovado' | 'recusado' | 'suspenso';
export type TipoDocumento = 'cnh' | 'crlv' | 'documento_foto' | 'antecedentes' | 'selfie';
export type SituacaoDocumento = 'enviado' | 'aprovado' | 'reprovado';
export type Turno = 'manha' | 'tarde' | 'noite' | 'madrugada';
export type TipoPix = 'cpf' | 'telefone' | 'email' | 'aleatoria';

export type DocumentoRede = {
  tipo: TipoDocumento;
  /** Arquivo guardado no servidor (criptografado, fora das pastas públicas). */
  arquivo: string;
  enviadoEm: string;
  situacao: SituacaoDocumento;
  /** Por que foi reprovado (o entregador vê para enviar de novo). */
  motivo?: string;
  /** Até quando vale (AAAA-MM-DD), anotado pela Central ao conferir CNH, documento do veículo e antecedentes. */
  validoAte?: string;
};

export type EventoRede = { em: string; por: string; acao: string; detalhe?: string };

/** Cadastro como o entregador e a Central veem (sem a senha). */
export type EntregadorRede = {
  id: string;
  nome: string;
  /** Só números, com DDD. */
  telefone: string;
  /** Só números. */
  cpf: string;
  /** AAAA-MM-DD. */
  nascimento: string;
  email?: string;
  cidade?: string;
  uf?: string;
  veiculo?: VeiculoRede;
  placa?: string;
  /** Moto: declara que a CNH tem a observação "Exerce Atividade Remunerada" (EAR). */
  cnhEar?: boolean;
  bairros: string[];
  /** 0 = domingo … 6 = sábado. */
  dias: number[];
  turnos: Turno[];
  pix?: { tipo: TipoPix; chave: string };
  termo?: { versao: string; aceitoEm: string };
  documentos: DocumentoRede[];
  situacao: SituacaoRede;
  /** Motivo da recusa, da suspensão ou a mensagem da correção pedida. */
  motivo?: string;
  historico: EventoRede[];
  criadoEm: string;
  atualizadoEm: string;
  enviadoEm?: string;
  aprovadoEm?: string;
  /**
   * PROVISÓRIO (fase de testes): cadastro aberto com a conta do gestor (id do usuário). Some junto com
   * `ENTRAR_COM_CONTA_DO_GESTOR` quando o sistema estiver pronto.
   */
  contaGestor?: string;
  /** Excluiu a conta: não entra mais; documentos e dados de pagamento ficam pelos prazos de guarda. */
  excluidoEm?: string;
};

export const VERSAO_TERMO = '2026-12-04';

export const NOME_VEICULO: Record<VeiculoRede, string> = {
  moto: 'Moto',
  carro: 'Carro',
  bike: 'Bicicleta',
  pe: 'A pé'
};
export const NOME_SITUACAO: Record<SituacaoRede, string> = {
  rascunho: 'Cadastro em andamento',
  em_analise: 'Em análise',
  pendente: 'Correção pedida',
  aprovado: 'Aprovado',
  recusado: 'Recusado',
  suspenso: 'Suspenso'
};
export const NOME_DOCUMENTO: Record<TipoDocumento, string> = {
  cnh: 'CNH com a observação EAR',
  crlv: 'Documento do veículo (CRLV) em dia',
  documento_foto: 'Documento com foto (RG ou CNH)',
  antecedentes: 'Certidão de antecedentes criminais (Polícia Federal)',
  selfie: 'Selfie segurando o documento'
};

/** Documentos que vencem: a Central anota a validade ao conferir. */
export const DOCUMENTOS_COM_VALIDADE: TipoDocumento[] = ['cnh', 'crlv', 'antecedentes'];
/** Aviso ao entregador quando falta isso (ou menos) para vencer. */
export const DIAS_DE_AVISO_DO_DOCUMENTO = 15;
/** Prazos de guarda (decisão do dono, 2026-12-04). */
export const GUARDA = {
  /** Cadastro reprovado ou abandonado: apaga tudo depois disso sem mexer. */
  abandonadoDias: 90,
  /** Depois de excluir a conta: fotos dos documentos. */
  fotosAposSairDias: 180,
  /** Depois de excluir a conta: nome, CPF e Pix (pagamentos e contas). */
  pagamentosAposSairAnos: 5
};
export const NOME_TURNO: Record<Turno, string> = {
  manha: 'Manhã',
  tarde: 'Tarde',
  noite: 'Noite',
  madrugada: 'Madrugada'
};
export const NOME_DIA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const soDigitos = (valor: string) => valor.replace(/\D/g, '');

/** CPF válido pelos dígitos verificadores (sequências repetidas não valem). */
export function cpfValido(valor: string) {
  const cpf = soDigitos(valor);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digito = (tamanho: number) => {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(cpf[i]) * (tamanho + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return digito(9) === Number(cpf[9]) && digito(10) === Number(cpf[10]);
}

/** Celular brasileiro com DDD (11 dígitos, começando por 9 depois do DDD). Aceita +55 na frente. */
export function telefoneValido(valor: string) {
  let numero = soDigitos(valor);
  if (numero.length === 13 && numero.startsWith('55')) numero = numero.slice(2);
  return /^[1-9]{2}9\d{8}$/.test(numero) ? numero : null;
}

/** Idade completa no dia `hoje` (AAAA-MM-DD). */
export function idade(nascimento: string, hoje: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nascimento) || !/^\d{4}-\d{2}-\d{2}$/.test(hoje)) return NaN;
  const [ano, mes, dia] = nascimento.split('-').map(Number);
  const [anoH, mesH, diaH] = hoje.split('-').map(Number);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return NaN;
  return anoH - ano - (mesH < mes || (mesH === mes && diaH < dia) ? 1 : 0);
}

export const IDADE_MINIMA = 18;

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23). Devolve sem traço e em maiúsculas, ou null. */
export function placaValida(valor: string) {
  const placa = valor.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placa) ? placa : null;
}

/** Confere a chave Pix pelo tipo. Devolve a chave normalizada ou null. */
export function chavePixValida(tipo: TipoPix, chave: string) {
  const valor = chave.trim();
  if (tipo === 'cpf') return cpfValido(valor) ? soDigitos(valor) : null;
  if (tipo === 'telefone') return telefoneValido(valor);
  if (tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor) ? valor.toLowerCase() : null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor) ? valor.toLowerCase() : null;
}

const precisaCnh = (veiculo?: VeiculoRede) => veiculo === 'moto' || veiculo === 'carro';

/**
 * Documentos que cada veículo exige: moto e carro, CNH com EAR e o documento do veículo; bicicleta e a pé, um
 * documento com foto. Todos: certidão de antecedentes e selfie.
 */
export function documentosExigidos(veiculo?: VeiculoRede): TipoDocumento[] {
  if (!veiculo) return [];
  return precisaCnh(veiculo) ? ['cnh', 'crlv', 'antecedentes', 'selfie'] : ['documento_foto', 'antecedentes', 'selfie'];
}

export type VencimentoDoDocumento = { tipo: TipoDocumento; validoAte: string; situacao: 'vencendo' | 'vencido' };

/** Documentos exigidos que vencem em até 15 dias ou já venceram (hoje = AAAA-MM-DD). */
export function documentosVencendo(entregador: EntregadorRede, hoje: string): VencimentoDoDocumento[] {
  const limite = new Date(Date.parse(`${hoje}T12:00:00Z`) + DIAS_DE_AVISO_DO_DOCUMENTO * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const lista: VencimentoDoDocumento[] = [];
  for (const tipo of documentosExigidos(entregador.veiculo)) {
    // Vale a validade do último documento aprovado: o novo, ainda sem conferir, não libera.
    const validoAte = [...entregador.documentos]
      .reverse()
      .find((documento) => documento.tipo === tipo && documento.situacao === 'aprovado')?.validoAte;
    if (!validoAte) continue;
    if (validoAte < hoje) lista.push({ tipo, validoAte, situacao: 'vencido' });
    else if (validoAte <= limite) lista.push({ tipo, validoAte, situacao: 'vencendo' });
  }
  return lista;
}

/** Algum documento exigido venceu: o entregador não recebe ofertas até mandar o novo. */
export const temDocumentoVencido = (entregador: EntregadorRede, hoje: string) =>
  documentosVencendo(entregador, hoje).some((item) => item.situacao === 'vencido');

/** O documento mais recente de cada tipo (o reenvio substitui o anterior). */
export const documentoAtual = (entregador: Pick<EntregadorRede, 'documentos'>, tipo: TipoDocumento) =>
  [...entregador.documentos].reverse().find((documento) => documento.tipo === tipo);

/** Bairros digitados: sem espaços sobrando, sem repetidos (ignorando acento e maiúsculas), até 20. */
export function normalizarBairros(lista: string[]) {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const item of lista) {
    const nome = item.replace(/\s+/g, ' ').trim().slice(0, 60);
    const chave = chaveDoBairro(nome);
    if (!nome || vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(nome);
  }
  return saida.slice(0, 20);
}
export const chaveDoBairro = (nome: string) =>
  nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();

export type Etapa = 'dados' | 'veiculo' | 'atuacao' | 'documentos' | 'pix' | 'termo';
export const ETAPAS: { id: Etapa; nome: string }[] = [
  { id: 'dados', nome: 'Seus dados' },
  { id: 'veiculo', nome: 'Veículo' },
  { id: 'atuacao', nome: 'Onde e quando' },
  { id: 'documentos', nome: 'Documentos' },
  { id: 'pix', nome: 'Pix para receber' },
  { id: 'termo', nome: 'Termo' }
];

/** O que ainda falta em cada etapa (vazio = pode enviar para análise). */
export function oQueFalta(entregador: EntregadorRede): { etapa: Etapa; texto: string }[] {
  const falta: { etapa: Etapa; texto: string }[] = [];
  if (!telefoneValido(entregador.telefone)) falta.push({ etapa: 'dados', texto: 'Informe o celular com DDD.' });
  if (!cpfValido(entregador.cpf)) falta.push({ etapa: 'dados', texto: 'Informe o CPF.' });
  if (!(idade(entregador.nascimento, new Date().toISOString().slice(0, 10)) >= 0))
    falta.push({ etapa: 'dados', texto: 'Informe a data de nascimento.' });
  if (!entregador.cidade || !entregador.uf) falta.push({ etapa: 'dados', texto: 'Informe a cidade e o estado.' });
  if (!entregador.veiculo) falta.push({ etapa: 'veiculo', texto: 'Escolha o veículo.' });
  else {
    if (precisaCnh(entregador.veiculo) && !entregador.placa)
      falta.push({ etapa: 'veiculo', texto: 'Informe a placa do veículo.' });
    if (entregador.veiculo === 'moto' && !entregador.cnhEar)
      falta.push({ etapa: 'veiculo', texto: 'Confirme que a CNH tem a observação EAR.' });
  }
  if (!entregador.bairros.length) falta.push({ etapa: 'atuacao', texto: 'Diga em quais bairros quer entregar.' });
  if (!entregador.dias.length || !entregador.turnos.length)
    falta.push({ etapa: 'atuacao', texto: 'Escolha os dias e os turnos em que costuma trabalhar.' });
  for (const tipo of documentosExigidos(entregador.veiculo)) {
    const atual = documentoAtual(entregador, tipo);
    if (!atual) falta.push({ etapa: 'documentos', texto: `Envie: ${NOME_DOCUMENTO[tipo]}.` });
    else if (atual.situacao === 'reprovado')
      falta.push({ etapa: 'documentos', texto: `Envie de novo: ${NOME_DOCUMENTO[tipo]}.` });
  }
  if (!entregador.pix) falta.push({ etapa: 'pix', texto: 'Cadastre a chave Pix para receber.' });
  else if (!pixNoProprioCpf(entregador))
    falta.push({ etapa: 'pix', texto: 'A chave Pix precisa ser o seu CPF (conta no seu nome).' });
  if (entregador.termo?.versao !== VERSAO_TERMO) falta.push({ etapa: 'termo', texto: 'Leia e aceite o termo.' });
  return falta;
}

/** A chave Pix é o CPF do próprio entregador: o repasse vai para uma conta no nome dele. */
export const pixNoProprioCpf = (entregador: Pick<EntregadorRede, 'pix' | 'cpf'>) =>
  entregador.pix?.tipo === 'cpf' && soDigitos(entregador.pix.chave) === soDigitos(entregador.cpf);

/** O entregador pode mexer no cadastro (antes de enviar, ou para corrigir o que a Central pediu). */
export const podeEditar = (situacao: SituacaoRede) => situacao === 'rascunho' || situacao === 'pendente';

/** Aprovado pode mandar de novo só o documento que vence (CNH, documento do veículo, antecedentes). */
export const podeRenovar = (entregador: EntregadorRede, tipo: TipoDocumento) =>
  entregador.situacao === 'aprovado' &&
  DOCUMENTOS_COM_VALIDADE.includes(tipo) &&
  documentosExigidos(entregador.veiculo).includes(tipo);

export type AcaoCentral = 'aprovar' | 'pedir_correcao' | 'recusar' | 'suspender' | 'reativar';

/** De qual situação cada ação da Central pode partir. */
const ORIGEM_DA_ACAO: Record<AcaoCentral, SituacaoRede[]> = {
  aprovar: ['em_analise'],
  pedir_correcao: ['em_analise'],
  recusar: ['em_analise', 'pendente'],
  suspender: ['aprovado'],
  reativar: ['suspenso']
};
export const DESTINO_DA_ACAO: Record<AcaoCentral, SituacaoRede> = {
  aprovar: 'aprovado',
  pedir_correcao: 'pendente',
  recusar: 'recusado',
  suspender: 'suspenso',
  reativar: 'aprovado'
};

/** Motivo do bloqueio da ação, ou null se ela pode ser feita. */
export function problemaDaAcao(entregador: EntregadorRede, acao: AcaoCentral, motivo = ''): string | null {
  if (!ORIGEM_DA_ACAO[acao].includes(entregador.situacao))
    return `Não dá para ${NOME_ACAO[acao].toLowerCase()} um cadastro "${NOME_SITUACAO[entregador.situacao]}".`;
  if ((acao === 'recusar' || acao === 'suspender' || acao === 'pedir_correcao') && motivo.trim().length < 5)
    return 'Escreva o motivo para o entregador entender o que aconteceu.';
  if (acao === 'aprovar') {
    const faltando = documentosExigidos(entregador.veiculo).filter(
      (tipo) => documentoAtual(entregador, tipo)?.situacao !== 'aprovado'
    );
    if (faltando.length) return `Confira e aprove antes: ${faltando.map((tipo) => NOME_DOCUMENTO[tipo]).join(', ')}.`;
    if (!pixNoProprioCpf(entregador)) return 'A chave Pix precisa ser o CPF do próprio entregador.';
  }
  if (acao === 'pedir_correcao') {
    const reprovados = entregador.documentos.filter((documento) => documento.situacao === 'reprovado');
    if (!reprovados.length && motivo.trim().length < 5) return 'Diga o que o entregador precisa corrigir.';
  }
  return null;
}

export const NOME_ACAO: Record<AcaoCentral, string> = {
  aprovar: 'Aprovar',
  pedir_correcao: 'Pedir correção',
  recusar: 'Recusar',
  suspender: 'Suspender',
  reativar: 'Reativar'
};
