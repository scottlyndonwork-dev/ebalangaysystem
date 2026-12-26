import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { MeFlow } from '@/components/me/me-flow';

export const metadata: Metadata = {
  title: waitlistStrings('ceb').meta.meTitle,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <MeFlow locale="ceb" />;
}
