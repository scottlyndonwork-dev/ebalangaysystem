import { Landing } from '@/components/landing/landing';
import { landingMetadata } from '@/lib/metadata';

export const metadata = landingMetadata('ceb', 'merchant_owner');

export default function Page() {
  return <Landing locale="ceb" initialRole="merchant_owner" />;
}
