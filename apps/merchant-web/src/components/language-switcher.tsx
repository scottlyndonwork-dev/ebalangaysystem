'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { cn, Select } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { LOCALE_COOKIE, rememberChoice } from '@/lib/cookie-names';

const OPTIONS: readonly { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'fil', label: 'Filipino' },
  { value: 'ceb', label: 'Cebuano' },
];

/** `signedIn` also saves the choice to the account, so texts and alerts use it. */
export function LanguageSwitcher({
  locale,
  signedIn,
  className,
}: {
  locale: Locale;
  signedIn?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const change = (value: string) => {
    rememberChoice(LOCALE_COOKIE, value);
    if (signedIn) void api.me.update({ locale: value as Locale }).catch(() => undefined);
    startTransition(() => router.refresh());
  };
  return (
    <Select
      aria-label={t('language')}
      value={locale}
      onValueChange={change}
      options={OPTIONS}
      disabled={pending}
      className={cn('w-32', className)}
    />
  );
}
