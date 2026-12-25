import { Landing } from '@/components/landing/landing';
import { landingMetadata } from '@/lib/metadata';

export const metadata = landingMetadata('ceb', 'customer');

export default function Page() {
  return <Landing locale="ceb" initialRole="customer" />;
}
