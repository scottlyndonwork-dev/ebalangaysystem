import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { LoginFlow } from '@/components/join/login-flow';
import { joinPath } from '@/lib/routes';

export const metadata: Metadata = {
  title: waitlistStrings('ceb').meta.loginTitle,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <LoginFlow locale="ceb" joinHref={joinPath('ceb')} />;
}
