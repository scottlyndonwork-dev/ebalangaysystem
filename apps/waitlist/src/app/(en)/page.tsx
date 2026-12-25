import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import { FoundationPreview } from '@/components/foundation-preview';
import { Logo } from '@/components/logo';

const t = waitlistStrings('en');

export default function Home() {
  return (
    <main className="mx-auto max-w-md px-4 py-4">
      <Logo href="/" label={t.header.logo} />
      <div className="mt-4">
        <FoundationPreview t={t} />
      </div>
    </main>
  );
}
