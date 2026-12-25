import { Button } from '@ebalangay/ui-web';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { SupportHeader } from '@/components/support/support-header';
import { getT } from '@/lib/locale';
import { getStoreFor } from '@/lib/store';
import { articleOfSlug, paragraphs, supportPath } from '@/lib/support';

type Props = PageProps<'/s/[storeId]/support/help/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = articleOfSlug((await params).slug);
  const t = await getT();
  return {
    title: article
      ? t(`merchant:support.help.articles.${article}.title`)
      : t('merchant:support.tabs.help'),
  };
}

export default async function HelpArticlePage({ params }: Props) {
  const { storeId, slug } = await params;
  const article = articleOfSlug(slug);
  if (!article) notFound();
  if (!(await getStoreFor(storeId, 'support'))) return <NoAccess />;
  const t = await getT();
  const key = `merchant:support.help.articles.${article}` as const;
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <SupportHeader storeId={storeId} current="help" />
      <Link
        href={supportPath(storeId, 'help')}
        className="self-start text-sm font-medium text-primary hover:underline"
      >
        {t('merchant:support.help.back')}
      </Link>
      <article className="flex max-w-2xl flex-col gap-3">
        <h2 className="text-lg font-semibold">{t(`${key}.title`)}</h2>
        <p className="text-muted-foreground">{t(`${key}.summary`)}</p>
        {paragraphs(t(`${key}.body`)).map((p) => (
          <p key={p} className="text-sm leading-relaxed">
            {p}
          </p>
        ))}
      </article>
      <div className="flex max-w-2xl flex-wrap items-center gap-3 border-t pt-4">
        <span className="text-sm">{t('merchant:support.help.stillNeed')}</span>
        <Button asChild variant="outline" size="sm">
          <Link href={supportPath(storeId, 'new')}>{t('merchant:support.help.ask')}</Link>
        </Button>
      </div>
    </div>
  );
}
