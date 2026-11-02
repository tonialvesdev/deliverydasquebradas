import { useEffect, useState } from 'react';
import { saveStoredValue, storageKey, storedValue } from './storage';
import { DEFAULT_PREP_TIMES, type PrepTimes } from './types';

/** Preferências do PDV neste computador: aceite automático, prazos de preparo e número de mesas. */
export function usePdvSettings(businessId: string) {
  const [autoAccept, setAutoAccept] = useState(() => storedValue(storageKey(businessId, 'auto_accept'), true));
  const [prepTimes, setPrepTimes] = useState<PrepTimes>(() =>
    storedValue(storageKey(businessId, 'prep_times'), DEFAULT_PREP_TIMES)
  );
  const [tableCount, setTableCount] = useState(() => storedValue(storageKey(businessId, 'table_count'), 10));

  useEffect(() => {
    saveStoredValue(storageKey(businessId, 'auto_accept'), autoAccept);
  }, [autoAccept, businessId]);
  useEffect(() => {
    saveStoredValue(storageKey(businessId, 'prep_times'), prepTimes);
  }, [businessId, prepTimes]);
  useEffect(() => {
    saveStoredValue(storageKey(businessId, 'table_count'), tableCount);
  }, [businessId, tableCount]);

  return { autoAccept, setAutoAccept, prepTimes, setPrepTimes, tableCount, setTableCount };
}
