import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { wrap } from '../utils/asyncHandler';
import { geocodeAddress } from '../services/geocoding';
import { isShortMapLink, pointFromMapLink } from '../../src/utils/linkDoMapa';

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

/** Só segue redirecionamentos para os endereços do próprio Google Maps. */
const GOOGLE_HOST = /^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.com(\.br)?)$/i;

/**
 * Ponto da loja pelo link do Google Maps (o endereço que o mapa gratuito não acha certo). Link curto
 * (maps.app.goo.gl, do botão Compartilhar) é seguido até o link completo, que traz o ponto.
 */
router.post(
  '/map-link',
  requireAuth,
  wrap(async (req: AuthenticatedRequest, res) => {
    const link = text(req.body?.link, 2000);
    let point = pointFromMapLink(link);
    if (!point && isShortMapLink(link)) {
      let next = link;
      for (let hop = 0; hop < 4 && !point; hop++) {
        const url = new URL(next);
        if (url.protocol !== 'https:' || !GOOGLE_HOST.test(url.hostname)) break;
        const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8_000) }).catch(() => null);
        const location = response?.headers.get('location');
        if (!location) break;
        next = new URL(location, url).toString();
        point = pointFromMapLink(next);
      }
    }
    if (!point)
      return res.status(404).json({
        message:
          'Não achamos o ponto nesse link. No Google Maps, toque e segure no local da loja e copie as coordenadas (ex.: -22.9137, -43.3473).'
      });
    res.json({ latitude: point[0], longitude: point[1] });
  })
);

export default router;
