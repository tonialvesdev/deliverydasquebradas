import { Router } from 'express';
import type { User } from '../../src/types';
import { quartaDoPagamento } from '../../src/utils/repasses';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { audit, requireStaffArea } from '../services/equipeInterna';
import { fechamentoDaQuarta, marcarRepasse } from '../services/repassesRede';
import { wrap } from '../utils/asyncHandler';

/** Central · Repasses dos entregadores (financeiro): fechamento de cada quarta, marcar como pago e planilha. */
const router = Router();
router.use(requireAuth, wrap(requireStaffArea('finance')));

const DIA = 86_400_000;
/** A última quarta que já chegou (hoje, se for quarta): é o repasse a pagar agora. */
const quartaAtual = (agora = Date.now()) => quartaDoPagamento(agora - 7 * DIA + 1);
const quartaValida = (valor: unknown) =>
  typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) && new Date(`${valor}T12:00:00Z`).getUTCDay() === 3
    ? valor
    : null;

router.get(
  '/',
  wrap(async (req, res) => {
    const quarta = quartaValida(req.query.quarta) ?? quartaAtual();
    res.json({ quarta, proxima: quartaDoPagamento(Date.now()), linhas: await fechamentoDaQuarta(quarta) });
  })
);

router.get(
  '/planilha',
  wrap(async (req, res) => {
    const quarta = quartaValida(req.query.quarta) ?? quartaAtual();
    const linhas = await fechamentoDaQuarta(quarta);
    const reais = (centavos: number) => (centavos / 100).toFixed(2).replace('.', ',');
    // Texto puro: nomes com =, +, - ou @ no começo não viram fórmula na planilha.
    const seguro = (texto: string) => `"${(/^[=+\-@]/.test(texto) ? `'${texto}` : texto).replace(/"/g, '""')}"`;
    const csv = [
      'Entregador;Entregas;Bruto;Acumulado;Débito abatido;A pagar;Situação',
      ...linhas.map((linha) =>
        [
          seguro(linha.nome),
          linha.entregas,
          reais(linha.brutoCentavos),
          reais(linha.acumuladoCentavos),
          reais(linha.abatidoCentavos),
          reais(linha.liquidoCentavos),
          linha.situacao === 'aberto' && linha.acumula ? 'acumula' : linha.situacao
        ].join(';')
      )
    ].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="repasses-${quarta}.csv"`);
    res.send(`﻿${csv}`);
  })
);

router.post(
  '/:entregadorId/:quarta/pagar',
  wrap(async (req: AuthenticatedRequest, res) => {
    const quarta = quartaValida(req.params.quarta);
    if (!quarta) return res.status(400).json({ message: 'Quarta-feira inválida.' });
    const staff = res.locals.staff.user as User;
    const resultado = await marcarRepasse(String(req.params.entregadorId), quarta, staff.name || staff.email);
    if ('erro' in resultado) return res.status(resultado.status ?? 400).json({ message: resultado.erro });
    await audit(staff, 'repasse marcado', `${req.params.entregadorId} ${quarta} ${resultado.linha.situacao}`);
    res.json(resultado);
  })
);

export default router;
