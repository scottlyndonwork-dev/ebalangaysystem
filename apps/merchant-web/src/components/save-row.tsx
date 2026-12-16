'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import type { Saving } from '@/lib/use-save';
import { FormError } from './code-form';

/** Save button with its result. Without `onClick` it submits the form around it. */
export function SaveRow({
  state,
  label,
  onClick,
}: {
  state: Pick<Saving, 'status' | 'error'>;
  label: string;
  onClick?: () => void;
}) {
  const { t } = useTranslation('merchant');
  return (
    <div className="mt-6 flex flex-col gap-4">
      <FormError>{state.error}</FormError>
      <div className="flex items-center gap-3">
        <Button
          type={onClick ? 'button' : 'submit'}
          disabled={state.status === 'saving'}
          onClick={onClick}
        >
          {label}
        </Button>
        <span role="status" className="text-sm text-primary">
          {state.status === 'saved' ? t('account.saved') : null}
        </span>
      </div>
    </div>
  );
}
