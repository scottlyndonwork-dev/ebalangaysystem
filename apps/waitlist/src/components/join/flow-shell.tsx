import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import type { ReactNode } from 'react';
import { SiteHeader } from '../site-header';

/** One centered column under the logo, for sign-up and login. */
export function FlowShell({
  t,
  homeHref,
  children,
}: {
  t: WaitlistResources;
  homeHref: string;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader t={t} homeHref={homeHref} />
      <main className="mx-auto w-full max-w-md px-4 pt-2 pb-16">{children}</main>
    </>
  );
}
