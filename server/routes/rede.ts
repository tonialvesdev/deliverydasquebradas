import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { User } from '../../src/types';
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
import { findOne, mutateCollection } from '../database/repository';
import {
  apagarDocumento,
  apagarTodosDocumentos,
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
        if (itens.some((item) => item.telefone === telefone))
          return { items: itens, result: { erro: 'Já existe um cadastro com este celular. Entre com ele.' } };
        if (itens.some((item) => item.cpf === cpf))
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
      if (existente?.situacao === 'aprovado') return { items: itens, result: existente };
      if (existente) {
        const aprovado: EntregadorGuardado = {
          ...existente,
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
    if (!podeEditar(atual.situacao)) return res.status(400).json({ message: 'Seu cadastro está em análise.' });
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

/** Excluir a conta (LGPD): apaga o cadastro e os documentos. Confirma com a senha (ou, no teste, com a conta do gestor). */
router.delete(
  '/eu',
  exigirEntregador,
  wrap(async (req: ComEntregador, res) => {
    const atual = await entregadorPorId(req.entregadorId!);
    if (!atual) return res.status(204).end();
    if (atual.senha && !verifyPassword(String(req.body?.senha ?? ''), atual.senha))
      return res.status(401).json({ message: 'Senha não confere.' });
    await apagarTodosDocumentos(atual.id);
    await mutateCollection<EntregadorGuardado, true>(COLECAO_REDE, (itens) => ({
      items: itens.filter((item) => item.id !== atual.id),
      result: true
    }));
    res.status(204).end();
  })
);

export default router;
