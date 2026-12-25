'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { formatCentavos } from '@ebalangay/shared';
import { cn, type DataTableLabels } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';

/** A peso amount; credits show a plus sign when `signed`, money owed shows in red. */
export function Money({ centavos, signed }: { centavos: number; signed?: boolean }) {
  return (
    <span className={cn('whitespace-nowrap tabular-nums', centavos < 0 && 'text-danger')}>
      {signed && centavos > 0 ? '+' : ''}
      {formatCentavos(centavos)}
    </span>
  );
}

const TONES = {
  good: 'bg-primary-soft',
  waiting: 'bg-accent-soft',
  bad: 'bg-danger-soft text-danger',
  muted: 'bg-muted text-muted-foreground',
} as const;

export function Pill({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span
      className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', TONES[tone])}
    >
      {children}
    </span>
  );
}

/** DataTable labels shared by the finance tables. */
export function useTableLabels(noResults: string): DataTableLabels {
  const { t } = useTranslation('merchant');
  return {
    search: '',
    columns: t('finance.table.columns'),
    exportCsv: '',
    previous: t('finance.table.previous'),
    next: t('finance.table.next'),
    noResults,
    sortBy: (column) => t('finance.table.sortBy', { column }),
  };
}
