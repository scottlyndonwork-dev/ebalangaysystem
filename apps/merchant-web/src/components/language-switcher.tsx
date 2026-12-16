'use client';
import { useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { Select } from '@ebalangay/ui-web';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';

const OPTIONS: readonly { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'fil', label: 'Filipino' },
  { value: 'ceb', label: 'Cebuano' },
];

/** `signedIn` also saves the choice to the account, so texts and alerts use it. */
export function LanguageSwitcher({ locale, signedIn }: { locale: Locale; signedIn?: boolean }) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const change = (value: string) => {
    document.cookie = `${LOCALE_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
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
      className="w-32"
    />
  );
}
