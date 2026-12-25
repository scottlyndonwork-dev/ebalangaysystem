import { waitlistTermsEn } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: waitlistTermsEn.title };

export default function Page() {
  return <LegalPage doc={waitlistTermsEn} />;
}
