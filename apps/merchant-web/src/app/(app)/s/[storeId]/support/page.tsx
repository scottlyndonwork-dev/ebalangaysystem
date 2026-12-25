import { Button } from '@ebalangay/ui-web';
import type { Metadata } from 'next';
import Link from 'next/link';
import { NoAccess } from '@/components/no-access';
import { SupportHeader } from '@/components/support/support-header';
import { TicketsTable } from '@/components/support/tickets-table';
import { getLocale, getT } from '@/lib/locale';
import { load } from '@/lib/server-api';
import { getStoreFor } from '@/lib/store';
import { supportPath, TICKET_ROWS_PER_PAGE } from '@/lib/support';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:nav.support') };
}

export default async function SupportPage({ params }: PageProps<'/s/[storeId]/support'>) {
  const { storeId } = await params;
  if (!(await getStoreFor(storeId, 'support'))) return <NoAccess />;
  const [t, locale, initial] = await Promise.all([
    getT(),
    getLocale(),
    load((api) => api.support.tickets({ limit: TICKET_ROWS_PER_PAGE })),
  ]);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <SupportHeader storeId={storeId} current="tickets" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t('merchant:support.tickets.intro')}
        </p>
        <Button asChild>
          <Link href={supportPath(storeId, 'new')}>{t('merchant:support.tickets.new')}</Link>
        </Button>
      </div>
      <TicketsTable storeId={storeId} locale={locale} initial={initial} />
    </div>
  );
}
