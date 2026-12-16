'use client';
import { isApiClientError } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { useCallback } from 'react';

/** A translated sentence for any failed API call. */
export function useErrorText(): (err: unknown) => string {
  const { t } = useTranslation(['errors', 'common']);
  return useCallback(
    (err) => (isApiClientError(err) ? t(err.i18nKey) : t('common:state.error')),
    [t],
  );
}
