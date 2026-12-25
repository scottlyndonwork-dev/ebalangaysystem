import { Landing } from '@/components/landing/landing';
import { landingMetadata } from '@/lib/metadata';

export const metadata = landingMetadata('en', 'merchant_owner');

export default function Page() {
  return <Landing locale="en" initialRole="merchant_owner" />;
}
