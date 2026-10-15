import { Router } from 'express';
import { demoCredentials } from '../services/demoAccount';

const router = Router();

/**
 * Credenciais da demonstração, para o botão "preencher acesso de demonstração".
 * Só responde quando MOSTRAR_CREDENCIAIS_DEMO=1: em instalação real, uma rota que
 * entrega senha em texto puro seria um problema.
 */
router.get('/', (_req, res) => {
  if (process.env.MOSTRAR_CREDENCIAIS_DEMO !== '1') {
    return res.status(404).json({ message: 'Rota não encontrada.' });
  }
  const credentials = demoCredentials();
  if (!credentials) return res.status(404).json({ message: 'Conta de demonstração não configurada.' });
  res.json(credentials);
});

export default router;
