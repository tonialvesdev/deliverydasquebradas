import { networkInterfaces } from 'node:os';
import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth';

const router = Router();

function interfacePriority(name: string) {
  return /wi-?fi|wireless|wlan/i.test(name)
    ? 0
    : /ethernet/i.test(name)
      ? 1
      : /virtual|vethernet|vmware|virtualbox|docker|wsl|loopback/i.test(name)
        ? 3
        : 2;
}

router.get('/local-network', requireAuth, (req, res) => {
  const enabled = process.env.MAISPEDIDO_LAN_TEST_ENABLED === 'true' || process.env.NODE_ENV !== 'production';
  if (!enabled) {
    res.json({ enabled: false, networks: [] });
    return;
  }

  // No desktop, API e interface usam a mesma porta temporária. Durante o
  // desenvolvimento, a interface é servida pelo Vite na porta 5173.
  const servesBuiltInterface = Boolean(process.env.MAISPEDIDO_WEB_DIR?.trim());
  const port = servesBuiltInterface ? req.socket.localPort : Number(process.env.MAISPEDIDO_DEV_CLIENT_PORT) || 5173;
  const networks = Object.entries(networkInterfaces())
    .flatMap(([name, addresses]) =>
      (addresses || [])
        .filter((item) => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
        .map((item) => ({ name, address: item.address, origin: `http://${item.address}:${port}` }))
    )
    .sort((a, b) => interfacePriority(a.name) - interfacePriority(b.name));

  res.json({ enabled: true, networks });
});

export default router;
