import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import Link from 'next/link';
import { siteConfig } from '../../site.config';
import { PRIVACY_PATH, TERMS_PATH } from '@/lib/routes';

const link = 'inline-flex min-h-12 items-center underline underline-offset-4 hover:text-sky-deep';

/** Items whose config value is empty are left out. The rider/supplier line is only a mailto. */
export function SiteFooter({ t }: { t: WaitlistResources }) {
  const { contactEmail, facebookUrl, legalName } = siteConfig;
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-[0.95rem] sm:px-6">
        {contactEmail && (
          <p>
            {t.footer.riderSupplier}{' '}
            <a href={`mailto:${contactEmail}`} className={`${link} text-sky-deep`}>
              {t.footer.interested}
            </a>
          </p>
        )}
        <ul className="flex flex-wrap items-center gap-x-5">
          <li>
            <Link href={PRIVACY_PATH} className={link}>
              {t.footer.privacy}
            </Link>
          </li>
          <li>
            <Link href={TERMS_PATH} className={link}>
              {t.footer.terms}
            </Link>
          </li>
          {facebookUrl && (
            <li>
              <a href={facebookUrl} rel="noopener noreferrer" className={link}>
                {t.footer.facebook}
              </a>
            </li>
          )}
          {contactEmail && (
            <li>
              <a href={`mailto:${contactEmail}`} className={link}>
                {contactEmail}
              </a>
            </li>
          )}
        </ul>
        {legalName && <p className="text-ink/75">{legalName}</p>}
      </div>
    </footer>
  );
}
