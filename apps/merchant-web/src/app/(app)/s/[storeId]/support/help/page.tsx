import type { Metadata } from 'next';
import { NoAccess } from '@/components/no-access';
import { HelpCenter } from '@/components/support/help-center';
import { SupportHeader } from '@/components/support/support-header';
import { getT } from '@/lib/locale';
import { getStoreFor } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:support.tabs.help') };
}

export default async function HelpPage({ params }: PageProps<'/s/[storeId]/support/help'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'support'))) return <NoAccess />;
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <SupportHeader storeId={storeId} current="help" />
      <HelpCenter storeId={storeId} />
    </div>
  );
}
