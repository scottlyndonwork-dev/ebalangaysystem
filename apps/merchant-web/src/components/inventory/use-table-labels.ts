'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { DataTableLabels } from '@ebalangay/ui-web';

/** Texts every stock table shares; `noResults` is the table's own. */
export function useTableLabels(noResults: string): DataTableLabels {
  const { t } = useTranslation('merchant');
  return {
    search: t('inventory.levels.search'),
    columns: t('inventory.table.columns'),
    // No export button on these tables.
    exportCsv: '',
    previous: t('inventory.table.previous'),
    next: t('inventory.table.next'),
    noResults,
    sortBy: (column) => t('inventory.table.sortBy', { column }),
  };
}
