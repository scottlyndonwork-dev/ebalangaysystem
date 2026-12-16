'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { User } from '@ebalangay/shared';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@ebalangay/ui-web';
import { CircleUserRound, ShieldCheck, Store } from 'lucide-react';
import Link from 'next/link';
import { LanguageSwitcher } from '../language-switcher';
import { SignOutButton } from '../sign-out-button';

export function UserMenu({ user, locale }: { user: User; locale: Locale }) {
  const { t } = useTranslation('merchant');
  const name = `${user.firstName} ${user.lastName}`.trim();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('userMenu')}>
          <CircleUserRound className="!size-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-64 flex-col gap-3">
        <div className="min-w-0">
          {name ? <p className="truncate text-sm font-semibold">{name}</p> : null}
          <p className="text-sm text-muted-foreground">{user.phone}</p>
        </div>
        <LanguageSwitcher locale={locale} signedIn className="w-full" />
        <div className="flex flex-col items-start border-t pt-2">
          <Button asChild variant="ghost" size="sm" className="w-full justify-start">
            <Link href="/account">
              <ShieldCheck aria-hidden />
              {t('account.title')}
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="w-full justify-start">
            <Link href="/open-store">
              <Store aria-hidden />
              {t('home.openAnother')}
            </Link>
          </Button>
          <SignOutButton className="w-full justify-start" />
        </div>
      </PopoverContent>
    </Popover>
  );
}
