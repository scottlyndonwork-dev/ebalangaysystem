import { waitlistPrivacyEn } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: waitlistPrivacyEn.title };

export default function Page() {
  return <LegalPage doc={waitlistPrivacyEn} />;
}
