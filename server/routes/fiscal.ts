import { Router } from 'express';
import type { StorefrontOrder } from '../../src/types';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { currentBusiness } from '../services/currentBusiness';
import {
  cancelInvoice,
  fiscalSettingsFor,
  invoicesFor,
  issueInvoiceForOrder,
  publicFiscalSettings,
  refreshInvoice,
  saveFiscalSettings
} from '../services/fiscal/invoices';
import type { NfcePaymentCode } from '../services/fiscal/nfce';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { recordActivity } from '../services/activity';
import { activityDetails } from '../../src/utils/atividades';

/** Notas fiscais (NFC-e) da loja: configuração, emissão, consulta e cancelamento. */
const router = Router();
router.use(requireAuth);

const RECENT_DAYS = 7;
const PAYMENT_CODES: NfcePaymentCode[] = ['01', '03', '04', '17', '99'];

router.get(
  '/settings',
  requirePermission('settings', 'orders', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(publicFiscalSettings(await fiscalSettingsFor(business.id)));
  })
);

router.put(
  '/settings',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await saveFiscalSettings(business.id, req.body);
    if ('error' in saved) return res.status(400).json({ message: saved.error });
    await recordActivity(
      req,
      'fiscal.settings',
      activityDetails(
        saved.value.environment === 'producao' ? 'Ambiente de produção' : 'Ambiente de homologação',
        saved.value.autoIssue ? 'emissão automática ligada' : 'emissão automática desligada'
      )
    );
    res.json(publicFiscalSettings(saved.value));
  })
);

/** Notas emitidas e os pedidos dos últimos dias, para emitir a nota de quem ainda não tem. */
router.get(
  '/invoices',
  requirePermission('orders', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const since = Date.now() - RECENT_DAYS * 86_400_000;
    const orders = (await readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id))
      .filter((order) => order.status !== 'cancelled' && Date.parse(order.createdAt) >= since)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 300)
      .map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        total: order.total,
        totalPending: order.totalPending,
        payment: order.payment,
        paymentLabel: order.paymentLabel,
        status: order.status,
        createdAt: order.createdAt
      }));
    res.json({ invoices: (await invoicesFor(business.id)).slice(0, 500), orders });
  })
);

router.post(
  '/invoices',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const paymentCode = PAYMENT_CODES.includes(req.body?.paymentCode)
      ? (req.body.paymentCode as NfcePaymentCode)
      : undefined;
    const cpf = typeof req.body?.cpf === 'string' && req.body.cpf.trim() ? req.body.cpf : undefined;
    const result = await issueInvoiceForOrder(business.id, String(req.body?.orderId ?? ''), { cpf, paymentCode });
    if ('error' in result) return res.status(result.status ?? 400).json({ message: result.error });
    await recordActivity(
      req,
      'fiscal.issue',
      activityDetails(
        `Pedido #${result.invoice.orderNumber}`,
        result.invoice.number && `NFC-e ${result.invoice.number}`
      )
    );
    res.status(201).json(result.invoice);
  })
);

router.post(
  '/invoices/:id/refresh',
  requirePermission('orders', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const invoice = await refreshInvoice(business.id, String(req.params.id));
    if (!invoice) return res.status(404).json({ message: 'Nota não encontrada.' });
    res.json(invoice);
  })
);

router.post(
  '/invoices/:id/cancel',
  requirePermission('orders'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await cancelInvoice(business.id, String(req.params.id), String(req.body?.justification ?? ''));
    if ('error' in result) return res.status(result.status ?? 400).json({ message: result.error });
    await recordActivity(
      req,
      'fiscal.cancel',
      activityDetails(
        `Pedido #${result.invoice.orderNumber}`,
        result.invoice.number && `NFC-e ${result.invoice.number}`
      )
    );
    res.json(result.invoice);
  })
);

export default router;
