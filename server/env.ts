import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Carrega o arquivo .env (se existir) antes de qualquer outro módulo do servidor.
 * Variáveis já definidas no ambiente (painel do provedor, systemd, Docker) têm prioridade.
 * Importe este arquivo primeiro: alguns módulos leem configurações ao carregar.
 */
const file = path.resolve(process.env.DELIVERYDQ_ENV_FILE || '.env');
if (existsSync(file)) {
  try {
    process.loadEnvFile(file);
  } catch (error) {
    console.warn(`[deliverydq] não foi possível ler ${file}:`, (error as Error).message);
  }
}
