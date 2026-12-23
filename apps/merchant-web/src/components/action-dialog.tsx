'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, Dialog } from '@ebalangay/ui-web';
import type { FormEvent, ReactNode } from 'react';
import { FormError } from '@/components/code-form';

/** A dialog holding one form with one submit button. */
export function ActionDialog({
  open,
  onOpenChange,
  title,
  submitLabel,
  destructive,
  busy,
  error,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  destructive?: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('common');
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} closeLabel={t('actions.close')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {error ? <FormError>{error}</FormError> : null}
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy}>
          {submitLabel}
        </Button>
      </form>
    </Dialog>
  );
}
