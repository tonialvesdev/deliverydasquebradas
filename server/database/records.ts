/**
 * Peças comuns aos dois bancos (SQLite e Postgres): cada documento de uma coleção
 * é gravado como o texto exato do `JSON.stringify`, numa posição (0, 1, 2…) que
 * guarda a ordem da lista.
 */

/** Um documento como fica no banco e nas cópias de segurança. */
export type RecordRow = { collection: string; position: number; data: string };

/** Serializa antes de abrir a transação: um valor impossível de gravar não chega a tocar o banco. */
export function serialize(name: string, items: unknown[]): string[] {
  try {
    return items.map((item) => {
      const text = JSON.stringify(item);
      if (text === undefined) throw new Error('valor não serializável');
      return text;
    });
  } catch (error) {
    throw new Error(`Falha ao gravar ${name}: ${(error as Error).message}`);
  }
}

export function parseRows<T>(name: string, rows: string[]): T[] {
  try {
    return rows.map((row) => JSON.parse(row) as T);
  } catch (error) {
    throw new Error(`Falha ao ler ${name}: ${(error as Error).message}`);
  }
}
