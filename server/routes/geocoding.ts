import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';
import { geocodeAddress } from '../services/geocoding';

const router = Router();
const text = (value: unknown, max = 140) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

router.post(
  '/address',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const street = text(req.body?.street);
    const number = text(req.body?.number, 20);
    const neighborhood = text(req.body?.neighborhood);
    const city = text(req.body?.city);
    const state = text(req.body?.state, 2).toUpperCase();
    const postalcode = text(req.body?.cep, 9).replace(/\D/g, '');
    if (!street || !number || !city || !state)
      return res.status(400).json({ message: 'Informe rua, número, cidade e estado.' });

    const result = await geocodeAddress({ cep: postalcode, street, number, neighborhood, city, state });
    if (!result)
      return res.status(404).json({ message: 'Endereço não localizado. Ajuste o ponto manualmente no mapa.' });
    res.json(result);
  })
);

export default router;
