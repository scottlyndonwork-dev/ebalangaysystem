'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Card, Input } from '@ebalangay/ui-web';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { articleMatches, HELP_ARTICLES, helpSlug, supportPath } from '@/lib/support';

/** Every help article, filtered as you type. */
export function HelpCenter({ storeId }: { storeId: string }) {
  const { t } = useTranslation('merchant');
  const [query, setQuery] = useState('');
  const text = (a: (typeof HELP_ARTICLES)[number]) => ({
    title: t(`support.help.articles.${a}.title`),
    summary: t(`support.help.articles.${a}.summary`),
    body: t(`support.help.articles.${a}.body`),
  });
  const shown = HELP_ARTICLES.filter((a) => articleMatches(query, text(a)));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('support.help.intro')}</p>
      <div className="relative max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          className="pl-9"
          value={query}
          placeholder={t('support.help.search')}
          aria-label={t('support.help.search')}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {shown.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {shown.map((a) => (
            <li key={a}>
              <Link href={supportPath(storeId, `help/${helpSlug(a)}`)} className="block h-full">
                <Card className="flex h-full flex-col gap-1 p-4 hover:bg-muted">
                  <span className="font-semibold">{text(a).title}</span>
                  <span className="text-sm text-muted-foreground">{text(a).summary}</span>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">
          {t('support.help.noMatch')}{' '}
          <Link
            href={supportPath(storeId, 'new')}
            className="font-medium text-primary hover:underline"
          >
            {t('support.help.ask')}
          </Link>
        </p>
      )}
    </div>
  );
}
