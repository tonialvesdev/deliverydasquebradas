import { findOne, mutateCollection, readCollection } from '../database/repository';
import {
  aplicarCampanha,
  campanhaQueVale,
  CONFIG_PADRAO,
  type CampanhaDeFrete,
  type ConfigDaRede
} from '../../src/utils/freteRede';

/** Frete e repasse da rede: a configuração da Central (uma só) e as campanhas de frete. */
export const COLECAO_CONFIG = 'rede-config';
export const COLECAO_CAMPANHAS = 'rede-campanhas';

type ConfigGuardada = ConfigDaRede & { id: 'geral' };

export async function configDaRede(): Promise<ConfigDaRede> {
  const guardada = await findOne<ConfigGuardada>(COLECAO_CONFIG, 'geral');
  if (!guardada) return CONFIG_PADRAO;
  const { id: _id, ...config } = guardada;
  return { ...CONFIG_PADRAO, ...config };
}

export async function salvarConfigDaRede(config: ConfigDaRede, por: string) {
  const guardada: ConfigGuardada = { ...config, id: 'geral', atualizadoEm: new Date().toISOString(), por };
  await mutateCollection<ConfigGuardada, true>(COLECAO_CONFIG, () => ({ items: [guardada], result: true }));
  return guardada;
}

export const campanhasDeFrete = () => readCollection<CampanhaDeFrete>(COLECAO_CAMPANHAS);

export async function salvarCampanha(campanha: CampanhaDeFrete) {
  await mutateCollection<CampanhaDeFrete, true>(COLECAO_CAMPANHAS, (lista) => ({
    items: [...lista.filter((item) => item.id !== campanha.id), campanha],
    result: true
  }));
  return campanha;
}

/** Frete da loja com a campanha que vale agora (só entrega). */
export async function freteComCampanha(lojaId: string, fee: number, agora = Date.now()) {
  return aplicarCampanha(fee, campanhaQueVale(await campanhasDeFrete(), lojaId, agora));
}
