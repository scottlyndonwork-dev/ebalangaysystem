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
    // Phones: one plain column. Wider screens: a white card on the pale sky page.
    <div className="min-h-dvh md:bg-sky-pale md:pb-16">
      <SiteHeader t={t} homeHref={homeHref} />
      <main className="mx-auto w-full max-w-md px-4 pt-2 pb-16 md:mt-4 md:max-w-lg md:rounded-[var(--radius-card)] md:bg-white md:px-10 md:py-10">
        {children}
      </main>
    </div>
  );
}
