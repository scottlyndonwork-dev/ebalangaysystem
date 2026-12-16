'use client';
import { useLogout } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button } from '@ebalangay/ui-web';
import { LogOut } from 'lucide-react';

export function SignOutButton({ className }: { className?: string }) {
  const { t } = useTranslation('auth');
  const logout = useLogout();
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      disabled={logout.isPending}
      onClick={() =>
        logout.mutate(undefined, { onSettled: () => window.location.assign('/login') })
      }
    >
      <LogOut aria-hidden />
      {t('signOut')}
    </Button>
  );
}
