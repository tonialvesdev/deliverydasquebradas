import { repasseDoEntregador } from '../services/repassesRede';
import { checkinValendo } from '../../src/utils/checkinQr';
import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Business, StorefrontDelivery, StorefrontOrder, User } from '../../src/types';
import { ENTRAR_COM_CONTA_DO_GESTOR } from '../../src/config/recursos';
import { staffAreas } from '../../src/config/equipeInterna';
import {
  chavePixValida,
  cpfValido,
  documentoAtual,
  documentosExigidos,
  IDADE_MINIMA,
  idade,
  normalizarBairros,
  oQueFalta,
  placaValida,
  podeEditar,
  podeRenovar,
  telefoneValido,
  VERSAO_TERMO,
  type TipoDocumento,
  type TipoPix,
  type Turno,
  type VeiculoRede
} from '../../src/utils/redeEntregadores';
import { AttemptLimiter } from '../auth/attempts';
import { hashPassword, verifyPassword } from '../auth/password';
import { getSession } from '../auth/session';
import { findOne, mutateCollection, readCollectionBy } from '../database/repository';
import {
  apagarDocumento,
  COLECAO_REDE,
  comEvento,
  criarSessaoRede,
  entregadorDaSessao,
  entregadorPorId,
  guardarDocumento,
  imagemDoEnvio,
  mudarEntregador,
  publico,
  todosEntregadores,
  type EntregadorGuardado
} from '../services/redeEntregadores';
import {
  aceitarOferta,
  avancarEtapa,
  checkinDaLoja,
  comecarEsperaDoCliente,
  encerrarClienteAusente,
  fotoDoClienteAusente,
  avisoPara,
  conferirCancelamento,
  entregaAtiva,
  entregasConcluidas,
  guardarPosicao,
  mudarPresenca,
  notaDoEntregador,
  ofertaPara,
  presencaDe,
  processarPrazos,
  recusarOferta,
  type Chamada
} from '../services/despachoRede';
import { POSICAO_VALIDA_MS, resumoDeGanhos } from '../../src/utils/despachoRede';
import { guardarTokenPush, pushLigado } from '../services/pushEntregador';
import { findByToken } from './storefront';
import { naoLidasDoPedido } from '../services/chatRede';
import { climaAgora } from '../services/clima';
import { validPoint } from '../../src/utils/rastreamento';
import { wrap } from '../utils/asyncHandler';

/** App do entregador da rede: conta, cadastro em etapas, documentos e envio para a análise da Central. */
const router = Router();

const texto = (valor: unknown, max: number) =>
  typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const hoje = () => new Date().toISOString().slice(0, 10);
const tentativasDeEntrada = new AttemptLimiter(8, 15 * 60_000);
const tentativasDeCadastro = new AttemptLimiter(5, 60 * 60_000);
const VEICULOS: VeiculoRede[] = ['moto', 'carro', 'bike', 'pe'];
const TURNOS: Turno[] = ['manha', 'tarde', 'noite', 'madrugada'];
const TIPOS_PIX: TipoPix[] = ['cpf', 'telefone', 'email', 'aleatoria'];
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

type ComEntregador = Request & { entregadorId?: string };

/** Só passa com a sessão do entregador (cabeçalho x-rede-token). */
function exigirEntregador(req: ComEntregador, res: Response, next: NextFunction) {
  const id = entregadorDaSessao(req.header('x-rede-token'));
  if (!id) return res.status(401).json({ message: 'Sua sessão expirou. Entre novamente.' });
  req.entregadorId = id;
  next();
}

const resposta = (entregador: EntregadorGuardado) => ({
  entregador: publico(entregador),
  falta: oQueFalta(publico(entregador))
});

/* ---------- conta ---------- */

router.post(
  '/cadastro',
  wrap(async (req: Request, res) => {
    const chave = `cadastro:${req.ip}`;
    if (tentativasDeCadastro.blockedFor(chave))
      return res.status(429).json({ message: 'Muitos cadastros deste aparelho. Tente de novo mais tarde.' });
    const nome = texto(req.body?.nome, 80);
    const telefone = telefoneValido(texto(req.body?.telefone, 24));
    const cpf = texto(req.body?.cpf, 20).replace(/\D/g, '');
    const nascimento = texto(req.body?.nascimento, 10);
    const senha = typeof req.body?.senha === 'string' ? req.body.senha : '';
    if (nome.split(' ').length < 2) return res.status(400).json({ message: 'Informe o nome completo.' });
    if (!telefone) return res.status(400).json({ message: 'Informe um celular com DDD.' });
    if (!cpfValido(cpf)) return res.status(400).json({ message: 'CPF inválido. Confira os números.' });
    const anos = idade(nascimento, hoje());
    if (Number.isNaN(anos)) return res.status(400).json({ message: 'Informe a data de nascimento.' });
    if (anos < IDADE_MINIMA) return res.status(400).json({ message: `É preciso ter ${IDADE_MINIMA} anos ou mais.` });
    if (senha.length < 8) return res.status(400).json({ message: 'A senha precisa ter pelo menos 8 caracteres.' });
    tentativasDeCadastro.record(chave);
    const agora = new Date().toISOString();
    const novo: EntregadorGuardado = {
      id: randomUUID(),
      nome,
      telefone,
      cpf,
      nascimento,
      bairros: [],
      dias: [],
      turnos: [],
      documentos: [],
      situacao: 'rascunho',
      historico: [{ em: agora, por: 'entregador', acao: 'Criou a conta' }],
      criadoEm: agora,
      atualizadoEm: agora,
      senha: hashPassword(senha)
    };
    const criado = await mutateCollection<EntregadorGuardado, EntregadorGuardado | { erro: string }>(
      COLECAO_REDE,
      (itens) => {
        if (itens.some((item) => item.telefone === telefone && !item.excluidoEm))
          return { items: itens, result: { erro: 'Já existe um cadastro com este celular. Entre com ele.' } };
        if (itens.some((item) => item.cpf === cpf && !item.excluidoEm))
          return { items: itens, result: { erro: 'Já existe um cadastro com este CPF.' } };
        return { items: [...itens, novo], result: novo };
      }
    );
    if (!criado || 'erro' in criado)
      return res.status(409).json({ message: criado?.erro ?? 'Não foi possível criar.' });
    res.status(201).json({ token: criarSessaoRede(criado.id), ...resposta(criado) });
  })
);

router.post(
  '/entrar',
  wrap(async (req: Request, res) => {
    const telefone = telefoneValido(texto(req.body?.telefone, 24)) ?? '';
    const chave = `entrar:${telefone}:${req.ip}`;
    if (tentativasDeEntrada.blockedFor(chave))
      return res.status(429).json({ message: 'Muitas tentativas. Espere alguns minutos e tente de novo.' });
    const entregador = (await todosEntregadores()).find((item) => item.telefone === telefone && item.senha);
    if (!entregador || !verifyPassword(String(req.body?.senha ?? ''), entregador.senha)) {
      tentativasDeEntrada.record(chave);
      return res.status(401).json({ message: 'Celular ou senha não conferem.' });
    }
    tentativasDeEntrada.reset(chave);
    res.json({ token: criarSessaoRede(entregador.id), ...resposta(entregador) });
  })
);

/**
 * PROVISÓRIO (fase de testes): troca a sessão do gestor por uma sessão de entregador ligada à mesma conta. Só para
 * administradores e equipe interna. Sai junto com ENTRAR_COM_CONTA_DO_GESTOR.
 */
router.post(
  '/entrar-com-gestor',
  wrap(async (req: Request, res) => {
    if (!ENTRAR_COM_CONTA_DO_GESTOR) return res.status(404).json({ message: 'Opção desligada.' });
    const sessao = getSession(req.header('x-session-token'));
    const usuario = sessao ? await findOne<User>('users', sessao.userId) : undefined;
    if (!sessao || !usuario || (usuario.passwordChangedAt && sessao.issuedAt < Date.parse(usuario.passwordChangedAt)))
      return res.status(401).json({ message: 'Entre no gestor primeiro.' });
    if (sessao.supportBy) return res.status(403).json({ message: 'Não disponível no acesso de suporte.' });
    if (!staffAreas(usuario).length)
      return res
        .status(403)
        .json({ message: 'Por enquanto, só a equipe do Delivery das Quebradas entra com a conta do gestor.' });
    const agora = new Date().toISOString();
    const entregador = await mutateCollection<EntregadorGuardado, EntregadorGuardado>(COLECAO_REDE, (itens) => {
      // A equipe entra direto, já aprovada: é para conhecer o app, não para passar pelo cadastro.
      const existente = itens.find((item) => item.contaGestor === usuario.id);
      // Sem veículo ninguém entra na fila das ofertas: a conta da equipe testa como moto.
      if (existente?.situacao === 'aprovado' && existente.veiculo) return { items: itens, result: existente };
      if (existente?.situacao === 'aprovado') {
        const comVeiculo: EntregadorGuardado = { ...existente, veiculo: 'moto', atualizadoEm: agora };
        return { items: itens.map((item) => (item.id === existente.id ? comVeiculo : item)), result: comVeiculo };
      }
      if (existente) {
        const aprovado: EntregadorGuardado = {
          ...existente,
          veiculo: existente.veiculo ?? 'moto',
          situacao: 'aprovado',
          aprovadoEm: agora,
          atualizadoEm: agora,
          historico: [
            ...existente.historico,
            { em: agora, por: 'entregador', acao: 'Conta da equipe: entrou sem cadastro' }
          ]
        };
        return { items: itens.map((item) => (item.id === existente.id ? aprovado : item)), result: aprovado };
      }
      const novo: EntregadorGuardado = {
        id: randomUUID(),
        nome: usuario.name,
        telefone: '',
        cpf: '',
        nascimento: '',
        email: usuario.email,
        bairros: [],
        dias: [],
        turnos: [],
        documentos: [],
        veiculo: 'moto',
        situacao: 'aprovado',
        aprovadoEm: agora,
        historico: [{ em: agora, por: 'entregador', acao: 'Conta da equipe: entrou sem cadastro' }],
        criadoEm: agora,
        atualizadoEm: agora,
        senha: '',
        contaGestor: usuario.id
      };
      return { items: [...itens, novo], result: novo };
    });
    if (!entregador) return res.status(500).json({ message: 'Não foi possível abrir o cadastro.' });
    res.json({ token: criarSessaoRede(entregador.id), ...resposta(entregador) });
  })
);

router.get(
  '/eu',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const entregador = await entregadorPorId(req.entregadorId!);
    if (!entregador) return res.status(401).json({ message: 'Cadastro não encontrado. Entre novamente.' });
    res.json(resposta(entregador));
  })
);

/** Dados de uma etapa. Só os campos enviados mudam; cada um é conferido. */
function aplicarEtapa(atual: EntregadorGuardado, corpo: Record<string, unknown>, todos: EntregadorGuardado[]) {
  const proximo = { ...atual };
  if ('telefone' in corpo) {
    const telefone = telefoneValido(texto(corpo.telefone, 24));
    if (!telefone) return { erro: 'Informe um celular com DDD.' };
    if (todos.some((item) => item.id !== atual.id && item.telefone === telefone))
      return { erro: 'Este celular já está em outro cadastro.' };
    proximo.telefone = telefone;
  }
  if ('cpf' in corpo) {
    const cpf = texto(corpo.cpf, 20).replace(/\D/g, '');
    if (!cpfValido(cpf)) return { erro: 'CPF inválido. Confira os números.' };
    if (todos.some((item) => item.id !== atual.id && item.cpf === cpf))
      return { erro: 'Este CPF já está em outro cadastro.' };
    proximo.cpf = cpf;
  }
  if ('nascimento' in corpo) {
    const nascimento = texto(corpo.nascimento, 10);
    const anos = idade(nascimento, hoje());
    if (Number.isNaN(anos)) return { erro: 'Informe a data de nascimento.' };
    if (anos < IDADE_MINIMA) return { erro: `É preciso ter ${IDADE_MINIMA} anos ou mais.` };
    proximo.nascimento = nascimento;
  }
  if ('nome' in corpo) {
    const nome = texto(corpo.nome, 80);
    if (nome.split(' ').length < 2) return { erro: 'Informe o nome completo.' };
    proximo.nome = nome;
  }
  if ('email' in corpo) {
    const email = texto(corpo.email, 120).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { erro: 'E-mail inválido.' };
    proximo.email = email || undefined;
  }
  if ('cidade' in corpo) proximo.cidade = texto(corpo.cidade, 60) || undefined;
  if ('uf' in corpo) {
    const uf = texto(corpo.uf, 2).toUpperCase();
    if (uf && !UFS.includes(uf)) return { erro: 'Estado inválido.' };
    proximo.uf = uf || undefined;
  }
  if ('veiculo' in corpo) {
    if (!VEICULOS.includes(corpo.veiculo as VeiculoRede)) return { erro: 'Escolha o veículo.' };
    proximo.veiculo = corpo.veiculo as VeiculoRede;
    if (proximo.veiculo === 'bike' || proximo.veiculo === 'pe') {
      proximo.placa = undefined;
      proximo.cnhEar = undefined;
    }
  }
  if ('placa' in corpo && corpo.placa) {
    const placa = placaValida(texto(corpo.placa, 10));
    if (!placa) return { erro: 'Placa inválida. Use o formato ABC1234 ou ABC1D23.' };
    proximo.placa = placa;
  }
  if ('cnhEar' in corpo) proximo.cnhEar = corpo.cnhEar === true;
  if ('bairros' in corpo) {
    if (!Array.isArray(corpo.bairros)) return { erro: 'Informe os bairros.' };
    proximo.bairros = normalizarBairros(corpo.bairros.filter((item): item is string => typeof item === 'string'));
  }
  if ('dias' in corpo) {
    if (!Array.isArray(corpo.dias)) return { erro: 'Escolha os dias.' };
    proximo.dias = [
      ...new Set(corpo.dias.filter((dia): dia is number => Number.isInteger(dia) && dia >= 0 && dia <= 6))
    ].sort();
  }
  if ('turnos' in corpo) {
    if (!Array.isArray(corpo.turnos)) return { erro: 'Escolha os turnos.' };
    proximo.turnos = TURNOS.filter((turno) => (corpo.turnos as unknown[]).includes(turno));
  }
  if ('pix' in corpo) {
    const pix = corpo.pix as { tipo?: unknown; chave?: unknown } | null;
    const tipo = pix?.tipo as TipoPix;
    if (!TIPOS_PIX.includes(tipo)) return { erro: 'Escolha o tipo da chave Pix.' };
    // Decisão do dono (2026-12-04): a chave Pix é o CPF do próprio entregador.
    if (tipo !== 'cpf')
      return { erro: 'Use o seu CPF como chave Pix: assim o repasse vai para uma conta no seu nome.' };
    const chave = chavePixValida(tipo, texto(pix?.chave, 120));
    if (!chave) return { erro: 'Chave Pix inválida para o tipo escolhido.' };
    // A conta que recebe tem de ser do próprio entregador: chave CPF só a dele.
    if (tipo === 'cpf' && chave !== proximo.cpf) return { erro: 'A chave CPF precisa ser o seu próprio CPF.' };
    proximo.pix = { tipo, chave };
  }
  if ('termo' in corpo) {
    if (corpo.termo !== true) return { erro: 'Aceite o termo para continuar.' };
    proximo.termo = { versao: VERSAO_TERMO, aceitoEm: new Date().toISOString() };
  }
  return proximo;
}

router.patch(
  '/eu',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const corpo = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const todos = await todosEntregadores();
    const resultado = await mudarEntregador(req.entregadorId!, (atual) => {
      if (!podeEditar(atual.situacao)) return { erro: 'Seu cadastro está em análise ou já foi decidido.' };
      return aplicarEtapa(atual, corpo, todos);
    });
    if (!resultado) return res.status(401).json({ message: 'Cadastro não encontrado. Entre novamente.' });
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    res.json(resposta(resultado));
  })
);

router.post(
  '/eu/documentos',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const tipo = req.body?.tipo as TipoDocumento;
    const atual = await entregadorPorId(req.entregadorId!);
    if (!atual) return res.status(401).json({ message: 'Cadastro não encontrado. Entre novamente.' });
    if (!podeEditar(atual.situacao) && !podeRenovar(atual, tipo))
      return res.status(400).json({ message: 'Seu cadastro está em análise.' });
    if (!documentosExigidos(atual.veiculo).includes(tipo))
      return res.status(400).json({ message: 'Escolha o veículo antes de enviar os documentos.' });
    const imagem = imagemDoEnvio(req.body?.imagem);
    if ('erro' in imagem) return res.status(400).json({ message: imagem.erro });
    const arquivo = await guardarDocumento(atual.id, imagem);
    const anteriores: string[] = [];
    const resultado = await mudarEntregador(atual.id, (agora) => {
      // Só fica a foto mais nova de cada tipo: a anterior é apagada (menos dado pessoal guardado).
      anteriores.push(...agora.documentos.filter((item) => item.tipo === tipo).map((item) => item.arquivo));
      return comEvento(
        {
          ...agora,
          documentos: [
            ...agora.documentos.filter((item) => item.tipo !== tipo),
            { tipo, arquivo, enviadoEm: new Date().toISOString(), situacao: 'enviado' }
          ]
        },
        {
          por: 'entregador',
          acao: documentoAtual(agora, tipo) ? 'Reenviou um documento' : 'Enviou um documento',
          detalhe: tipo
        }
      );
    });
    if (!resultado || 'erro' in resultado) {
      await apagarDocumento(atual.id, arquivo);
      return res.status(400).json({ message: 'Não foi possível salvar a foto.' });
    }
    await Promise.all(anteriores.map((anterior) => apagarDocumento(atual.id, anterior)));
    res.json(resposta(resultado));
  })
);

router.post(
  '/eu/enviar',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const resultado = await mudarEntregador(req.entregadorId!, (atual) => {
      if (!podeEditar(atual.situacao)) return { erro: 'Seu cadastro já foi enviado.' };
      const falta = oQueFalta(publico(atual));
      if (falta.length) return { erro: falta[0].texto };
      return comEvento(
        { ...atual, situacao: 'em_analise', enviadoEm: new Date().toISOString(), motivo: undefined },
        {
          por: 'entregador',
          acao: atual.situacao === 'pendente' ? 'Enviou a correção' : 'Enviou o cadastro para análise'
        }
      );
    });
    if (!resultado) return res.status(401).json({ message: 'Cadastro não encontrado. Entre novamente.' });
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    res.json(resposta(resultado));
  })
);

/**
 * Excluir a conta (LGPD): sai na hora (sem senha, sem celular, fora das ofertas). Pelos prazos de guarda, as fotos dos
 * documentos ficam 6 meses e nome, CPF e Pix 5 anos (pagamentos), e depois são apagados (limparCadastrosAntigos).
 * Confirma com a senha (ou, no teste, com a conta do gestor).
 */
router.delete(
  '/eu',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const atual = await entregadorPorId(req.entregadorId!);
    if (!atual) return res.status(204).end();
    if (atual.senha && !verifyPassword(String(req.body?.senha ?? ''), atual.senha))
      return res.status(401).json({ message: 'Senha não confere.' });
    const agora = new Date().toISOString();
    await mutateCollection<EntregadorGuardado, true>(COLECAO_REDE, (itens) => ({
      items: itens.map((item) =>
        item.id === atual.id
          ? {
              ...item,
              senha: '',
              telefone: '',
              email: undefined,
              situacao: 'suspenso' as const,
              motivo: 'Conta excluída pelo entregador.',
              excluidoEm: agora,
              atualizadoEm: agora,
              historico: [...item.historico, { em: agora, por: 'entregador', acao: 'Excluiu a conta' }]
            }
          : item
      ),
      result: true
    }));
    await mudarPresenca(atual.id, false).catch(() => undefined);
    res.status(204).end();
  })
);

/* ---------- trabalho (fase 3): online, ofertas, entrega em andamento e ganhos ---------- */

/** Só o entregador aprovado trabalha; os outros continuam no cadastro. */
async function exigirAprovado(req: ComEntregador, res: Response, next: NextFunction) {
  const entregador = await entregadorPorId(req.entregadorId!);
  if (!entregador) return res.status(401).json({ message: 'Cadastro não encontrado. Entre novamente.' });
  if (entregador.situacao !== 'aprovado')
    return res.status(403).json({ message: 'Seu cadastro ainda não foi aprovado.' });
  next();
}
const trabalho = Router();
trabalho.use(exigirEntregador, wrap(exigirAprovado));

const enderecoDoPedido = (pedido: StorefrontOrder) =>
  pedido.address
    ? `${pedido.address.street}, ${pedido.address.number}${pedido.address.complement ? ` (${pedido.address.complement})` : ''} · ${pedido.address.neighborhood}`
    : (pedido.addressText ?? '');

/** O que cobrar na porta: nada se já foi pago pelo app. */
function cobrancaNaPorta(pedido: StorefrontOrder) {
  if (pedido.pixOnline || pedido.onlinePayment || pedido.paidAt) return { pago: true as const };
  return {
    pago: false as const,
    valor: pedido.total,
    forma:
      pedido.paymentLabel ?? (pedido.payment === 'cash' ? 'Dinheiro' : pedido.payment === 'card' ? 'Cartão' : 'Pix'),
    trocoPara: pedido.changeFor
  };
}

async function entregaParaTela(chamada: Chamada) {
  const [pedido, loja, delivery, checkin] = await Promise.all([
    findOne<StorefrontOrder>('storefront-orders', chamada.id),
    findOne<Business>('businesses', chamada.businessId),
    readCollectionBy<StorefrontDelivery>('storefront-delivery', 'businessId', chamada.businessId),
    checkinDaLoja(chamada.businessId)
  ]);
  const enderecoLoja = delivery[0]?.address;
  return {
    pedido: chamada.id,
    numero: pedido?.ticketNumber ?? pedido?.orderNumber,
    etapa: chamada.etapa,
    repasseCentavos: chamada.repasseCentavos,
    kmEntrega: chamada.kmEntrega,
    exigeCodigo: chamada.exigeCodigo,
    // Indo à loja com o QR de check-in valendo: "cheguei na loja" pede o QR.
    pedeCheckin: chamada.etapa === 'indo_loja' && checkinValendo(checkin ?? undefined, Date.now()),
    loja: {
      nome: loja?.name ?? 'Loja',
      telefone: loja?.whatsapp ?? '',
      endereco: enderecoLoja ? `${enderecoLoja.street}, ${enderecoLoja.number} · ${enderecoLoja.neighborhood}` : '',
      ...chamada.loja
    },
    // O endereço completo do cliente só aparece depois do aceite (aqui a entrega já foi aceita).
    cliente: pedido
      ? {
          nome: pedido.customerName,
          telefone: pedido.customerPhone,
          endereco: enderecoDoPedido(pedido),
          latitude: chamada.cliente?.latitude,
          longitude: chamada.cliente?.longitude
        }
      : undefined,
    itens: pedido?.items.reduce((soma, item) => soma + item.quantity, 0) ?? 0,
    observacao: pedido?.note,
    // Cliente não atende: a espera de 10 min conta pela hora do servidor.
    ausente: chamada.ausente ? { iniciadoEm: chamada.ausente.iniciadoEm } : undefined,
    agora: new Date().toISOString(),
    cobranca: pedido ? cobrancaNaPorta(pedido) : { pago: true as const }
  };
}

trabalho.get(
  '/',
  wrap(async (req: ComEntregador, res) => {
    const id = req.entregadorId!;
    await processarPrazos();
    const [presenca, concluidas] = await Promise.all([presencaDe(id), entregasConcluidas(id)]);
    let ativa = await entregaAtiva(id);
    if (ativa && (await conferirCancelamento(ativa)).situacao === 'cancelada') ativa = undefined;
    const aviso = (await avisoPara(id)) ?? undefined;
    const aberta = ativa ? undefined : await ofertaPara(id);
    let oferta;
    if (aberta) {
      const [pedido, loja] = await Promise.all([
        findOne<StorefrontOrder>('storefront-orders', aberta.chamada.id),
        findOne<Business>('businesses', aberta.chamada.businessId)
      ]);
      oferta = {
        pedido: aberta.chamada.id,
        loja: loja?.name ?? 'Loja',
        // Antes do aceite, só o bairro do cliente.
        bairroCliente: pedido?.address?.neighborhood ?? '',
        kmAteLoja: aberta.oferta.kmAteLoja,
        kmEntrega: aberta.chamada.kmEntrega,
        repasseCentavos: aberta.chamada.repasseCentavos,
        expiraEm: aberta.oferta.expiraEm,
        agora: new Date().toISOString()
      };
    }
    res.json({
      online: Boolean(presenca?.online),
      posicaoRecente: Boolean(presenca?.em && Date.now() - Date.parse(presenca.em) < POSICAO_VALIDA_MS),
      oferta,
      entrega: ativa ? await entregaParaTela(ativa) : undefined,
      mensagensNaoLidas: ativa ? await naoLidasDoPedido(ativa.id, 'entregador') : 0,
      ganhos: resumoDeGanhos(
        concluidas.map((item) => ({ entregueEm: item.entregueEm, repasseCentavos: item.repasseCentavos })),
        new Date()
      ),
      aviso
    });
  })
);

/** Repasse: a próxima quarta (estimativa), o débito em aberto e os últimos repasses (aba Ganhos). */
trabalho.get(
  '/repasse',
  wrap(async (req: ComEntregador, res) => {
    res.json(await repasseDoEntregador(req.entregadorId!));
  })
);

/** Nota do entregador (lojas e clientes): na aba Ganhos, sem pesar a consulta de 3 em 3 segundos. */
trabalho.get(
  '/nota',
  wrap(async (req: ComEntregador, res) => {
    res.json(await notaDoEntregador(req.entregadorId!));
  })
);

trabalho.post(
  '/online',
  wrap(async (req: ComEntregador, res) => {
    await mudarPresenca(req.entregadorId!, req.body?.online === true);
    res.json({ online: req.body?.online === true });
  })
);

trabalho.post(
  '/posicao',
  wrap(async (req: ComEntregador, res) => {
    const ponto = { latitude: Number(req.body?.latitude), longitude: Number(req.body?.longitude) };
    if (!validPoint(ponto)) return res.status(400).json({ message: 'Posição inválida.' });
    const precisao = Number(req.body?.precisao);
    const guardada = await guardarPosicao(
      req.entregadorId!,
      ponto,
      Number.isFinite(precisao) && precisao > 0 ? Math.round(precisao) : undefined
    );
    res.json({ guardada });
  })
);

trabalho.post(
  '/ofertas/:pedido/aceitar',
  wrap(async (req: ComEntregador, res) => {
    const entregador = await entregadorPorId(req.entregadorId!);
    if (!entregador) return res.status(401).json({ message: 'Cadastro não encontrado.' });
    if (await entregaAtiva(entregador.id))
      return res.status(409).json({ message: 'Termine a entrega em andamento antes de aceitar outra.' });
    const resultado = await aceitarOferta(entregador, String(req.params.pedido));
    if ('erro' in resultado) return res.status(409).json({ message: resultado.erro });
    res.json({ entrega: await entregaParaTela(resultado.chamada) });
  })
);

trabalho.post(
  '/ofertas/:pedido/recusar',
  wrap(async (req: ComEntregador, res) => {
    await recusarOferta(req.entregadorId!, String(req.params.pedido));
    res.status(204).end();
  })
);

trabalho.post(
  '/entrega/avancar',
  wrap(async (req: ComEntregador, res) => {
    const codigo = typeof req.body?.codigo === 'string' ? req.body.codigo.slice(0, 8) : undefined;
    const checkin = typeof req.body?.checkin === 'string' ? req.body.checkin.slice(0, 40) : undefined;
    const resultado = await avancarEtapa(req.entregadorId!, codigo, Date.now(), checkin);
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json({
      entrega: resultado.chamada.etapa === 'entregue' ? undefined : await entregaParaTela(resultado.chamada)
    });
  })
);

trabalho.get(
  '/corridas',
  wrap(async (req: ComEntregador, res) => {
    const concluidas = (await entregasConcluidas(req.entregadorId!)).slice(0, 100);
    const nomes = new Map<string, string>();
    for (const item of concluidas)
      if (!nomes.has(item.businessId))
        nomes.set(item.businessId, (await findOne<Business>('businesses', item.businessId))?.name ?? 'Loja');
    res.json({
      corridas: concluidas.map((item) => ({
        pedido: item.id,
        loja: nomes.get(item.businessId),
        entregueEm: item.entregueEm,
        kmEntrega: item.kmEntrega,
        repasseCentavos: item.repasseCentavos
      }))
    });
  })
);

/** Tempo atual onde o entregador está (o mapa muda com chuva, nuvens, sol, dia e noite). */
trabalho.get(
  '/clima',
  wrap(async (req: ComEntregador, res) => {
    const ponto = { latitude: Number(req.query.lat), longitude: Number(req.query.lng) };
    if (!validPoint(ponto)) return res.status(400).json({ message: 'Posição inválida.' });
    res.json({ clima: await climaAgora(ponto.latitude, ponto.longitude) });
  })
);

/** "Cliente não atende": começa a espera de 10 minutos no endereço. */
trabalho.post(
  '/entrega/ausente',
  wrap(async (req: ComEntregador, res) => {
    const resultado = await comecarEsperaDoCliente(req.entregadorId!);
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json({ entrega: await entregaParaTela(resultado.chamada) });
  })
);

/** Depois da espera: a foto do local encerra a entrega como cliente ausente (o entregador recebe a viagem). */
trabalho.post(
  '/entrega/ausente/foto',
  wrap(async (req: ComEntregador, res) => {
    const foto = imagemDoEnvio(req.body?.imagem);
    if ('erro' in foto) return res.status(400).json({ message: foto.erro });
    const ponto = { latitude: Number(req.body?.latitude), longitude: Number(req.body?.longitude) };
    const resultado = await encerrarClienteAusente(req.entregadorId!, foto, validPoint(ponto) ? ponto : undefined);
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json({ repasseCentavos: resultado.chamada.repasseCentavos });
  })
);

/** Cliente recusou o pedido na porta: a foto do local (com a posição) encerra a entrega; o entregador recebe a viagem. */
trabalho.post(
  '/entrega/recusou/foto',
  wrap(async (req: ComEntregador, res) => {
    const foto = imagemDoEnvio(req.body?.imagem);
    if ('erro' in foto) return res.status(400).json({ message: foto.erro });
    const ponto = { latitude: Number(req.body?.latitude), longitude: Number(req.body?.longitude) };
    const resultado = await encerrarClienteAusente(
      req.entregadorId!,
      foto,
      validPoint(ponto) ? ponto : undefined,
      Date.now(),
      'recusou'
    );
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json({ repasseCentavos: resultado.chamada.repasseCentavos });
  })
);

/** O app Android manda o endereço de notificação do celular (Firebase) para a oferta chegar com o app fechado. */
trabalho.post(
  '/push',
  wrap(async (req: ComEntregador, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token || token.length > 4096) return res.status(400).json({ message: 'Endereço de notificação inválido.' });
    await guardarTokenPush(req.entregadorId!, token);
    res.json({ ligado: pushLigado() });
  })
);

router.use('/trabalho', trabalho);

/** Foto do cliente ausente, para o próprio cliente (pelo link do acompanhamento) e para a loja. */
router.get(
  '/ausencia/:token/foto',
  wrap(async (req: Request, res) => {
    const pedido = await findByToken(String(req.params.token));
    if (!pedido?.clienteAusente) return res.status(404).json({ message: 'Foto não encontrada.' });
    const foto = await fotoDoClienteAusente(pedido.id);
    if (!foto) return res.status(404).json({ message: 'Foto não encontrada.' });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(foto);
  })
);

export default router;
