import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { JoinFlow } from '@/components/join/join-flow';

export const metadata: Metadata = {
  title: waitlistStrings('ceb').meta.joinTitle,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <JoinFlow locale="ceb" />;
}
