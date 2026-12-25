'use client';

import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import { findBarangay, type WaitlistMe } from '@ebalangay/shared';
import { siteConfig } from '../../../site.config';
import { Boat } from '../boat';

/**
 * "You're in." with the finished boat and the real number. Phase 5 moves this to /me and adds
 * counts, sharing and account settings.
 */
export function JoinedSummary({ t, me }: { t: WaitlistResources; me: WaitlistMe }) {
  const business = me.signupRole === 'merchant_owner';
  const signup = me.signups.find((s) => s.role === me.signupRole) ?? me.signups[0];
  const place = findBarangay(me.barangayCode)?.name ?? me.outsideCity ?? '';
  const numberLine =
    business && siteConfig.foundingOfferEnabled ? t.me.foundingMerchant : t.me.earlyBird;
  const next = business
    ? t.me.business.next
    : siteConfig.openByBarangay && me.barangayCode
      ? fill(t.me.customer.next, { barangay: place })
      : t.me.nextCitywide;
  return (
    <div className="flex flex-col gap-5">
      <Boat placed={10} label={fill(t.boat.label, { placed: 10, total: 10 })} className="mx-auto" />
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
        {business && me.businessName
          ? fill(t.me.business.heading, { business: me.businessName })
          : fill(t.me.customer.heading, { name: me.firstName })}
      </h1>
      {signup && (
        <p className="self-start rounded-full bg-sky-pale px-4 py-1.5 font-semibold">
          {fill(numberLine, { n: signup.number })}
        </p>
      )}
      <p>{next}</p>
    </div>
  );
}
