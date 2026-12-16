import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { Notice } from '@/components/notice';
import { getT } from '@/lib/locale';
import { isSection } from '@/lib/sections';
import { getStoreFor } from '@/lib/store';

type Props = PageProps<'/s/[storeId]/[section]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return isSection(section) ? { title: (await getT())(`merchant:nav.${section}`) } : {};
}

/** Sections without their own page yet. A folder named after a section takes over from this. */
export default async function SectionPage({ params }: Props) {
  const { storeId, section } = await params;
  if (!isSection(section)) notFound();
  if (!(await getStoreFor(storeId, section))) return <NoAccess />;
  const t = await getT();
  return (
    <Notice title={t(`merchant:nav.${section}`)} body={t('merchant:comingSoon.body')}>
      <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
        {t('merchant:comingSoon.title')}
      </span>
    </Notice>
  );
}
