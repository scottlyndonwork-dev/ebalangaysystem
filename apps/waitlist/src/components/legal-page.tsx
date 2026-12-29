import { fill, waitlistStrings, type LegalDoc } from '@ebalangay/i18n/waitlist';
import Link from 'next/link';
import { siteConfig } from '../../site.config';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

const values = { legalName: siteConfig.legalName, contactEmail: siteConfig.contactEmail };

/** Fills config values; a line whose value is still empty is dropped, never shown with a gap. */
const lines = (items: string[] = []) =>
  items
    .filter(
      (line) =>
        !/\{\{(\w+)\}\}/.test(line) ||
        [...line.matchAll(/\{\{(\w+)\}\}/g)].every(([, k]) => values[k as keyof typeof values]),
    )
    .map((line) => fill(line, values));

/** Shows a full https:// address in a line as a link that opens in a new tab. */
function withLinks(line: string) {
  return line.split(/(https:\/\/\S+[^\s.,;:)])/).map((part, i) =>
    i % 2 ? (
      <a
        key={part}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold break-all text-sky-deep underline underline-offset-4"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const t = waitlistStrings('en');
  return (
    <>
      <SiteHeader
        t={t}
        homeHref="/"
        action={
          <Link
            href="/"
            className="flex min-h-12 items-center px-2 text-[0.95rem] font-semibold text-sky-deep underline underline-offset-4"
          >
            {t.legal.back}
          </Link>
        }
      />
      <main className="mx-auto max-w-2xl px-4 pt-6 pb-16 sm:px-6">
        <p className="rounded-[var(--radius-card)] border-2 border-ink bg-sky-pale px-4 py-3 font-semibold">
          {t.legal.draft}
        </p>
        <h1 className="mt-8 text-[2.125rem] leading-tight font-bold tracking-tight">{doc.title}</h1>
        {doc.short && (
          <p className="mt-6 rounded-[var(--radius-card)] border border-line p-5 text-lg">
            {doc.short}
          </p>
        )}
        {doc.sections.map((s) => {
          const body = lines(s.body);
          const list = lines(s.list);
          const after = lines(s.after);
          if (!body.length && !list.length && !after.length) return null;
          return (
            <section key={s.heading} className="mt-10">
              <h2 className="text-2xl leading-tight font-bold">{s.heading}</h2>
              {body.map((p) => (
                <p key={p} className="mt-3">
                  {withLinks(p)}
                </p>
              ))}
              {list.length > 0 && (
                <ul className="mt-3 flex list-disc flex-col gap-2 pl-6">
                  {list.map((li) => (
                    <li key={li}>{withLinks(li)}</li>
                  ))}
                </ul>
              )}
              {after.map((p) => (
                <p key={p} className="mt-3">
                  {withLinks(p)}
                </p>
              ))}
            </section>
          );
        })}
      </main>
      <SiteFooter t={t} />
    </>
  );
}
