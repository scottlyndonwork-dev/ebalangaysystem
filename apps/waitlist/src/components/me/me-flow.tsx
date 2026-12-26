'use client';

import { isApiClientError } from '@ebalangay/api-client/core';
import { fill, waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import { findBarangay, type WaitlistMe } from '@ebalangay/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { siteConfig } from '../../../site.config';
import { api } from '@/lib/api';
import { PLANK_COUNT } from '@/lib/boat';
import { errorMessage } from '@/lib/messages';
import { joinPath, landingPath, loginPath, questionsPath } from '@/lib/routes';
import { shareLink, shareText } from '@/lib/share';
import { clearQueuedAnswers } from '@/lib/survey-queue';
import { barangayOf, track } from '@/lib/track';
import { Boat } from '../boat';
import { Button, ButtonLink } from '../button';
import { FieldError } from '../field-error';
import { DetailsStep } from '../join/details-step';
import { FlowShell } from '../join/flow-shell';
import { WelcomeBack } from '../join/welcome-back';
import { ShareBox } from './share-box';

const ROW_BUTTON = 'shrink-0 text-[0.95rem] whitespace-nowrap';
const QUIET_BUTTON =
  'min-h-12 px-1 font-semibold text-ink underline underline-offset-4 hover:text-sky-deep disabled:opacity-60';

type View =
  | { name: 'loading' }
  | { name: 'account' }
  | { name: 'edit' }
  | { name: 'deleted' }
  | { name: 'error'; message: string };

/** /me: the confirmation and account page. Needs a session; without one it goes to /login. */
export function MeFlow({ locale }: { locale: WaitlistLocale }) {
  const t = waitlistStrings(locale);
  const router = useRouter();
  const home = landingPath(locale, 'customer');
  const [view, setView] = useState<View>({ name: 'loading' });
  const [me, setMe] = useState<WaitlistMe | null>(null);
  const [saved, setSaved] = useState(false);

  async function load() {
    setView({ name: 'loading' });
    try {
      const person = await api.waitlist.me();
      if (person.next === 'details') {
        router.replace(joinPath(locale));
        return;
      }
      setMe(person);
      setView({ name: 'account' });
    } catch (err) {
      if (isApiClientError(err) && (err.status === 401 || err.status === 403)) {
        router.replace(loginPath(locale));
        return;
      }
      setView({ name: 'error', message: errorMessage(t, err) });
    }
  }

  useEffect(() => {
    void load();
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FlowShell t={t} homeHref={home}>
      <WelcomeBack t={t} />
      {view.name === 'account' && me && (
        <Account
          locale={locale}
          me={me}
          saved={saved}
          onEdit={() => {
            setSaved(false);
            setView({ name: 'edit' });
          }}
          onChange={setMe}
          onDeleted={() => {
            clearQueuedAnswers();
            setMe(null);
            setView({ name: 'deleted' });
          }}
          onLoggedOut={() => {
            clearQueuedAnswers();
            router.replace(home);
          }}
        />
      )}
      {view.name === 'edit' && me && (
        <DetailsStep
          t={t}
          me={me}
          onSaved={(next) => {
            setMe(next);
            setSaved(true);
            setView({ name: 'account' });
          }}
          onCancel={() => setView({ name: 'account' })}
        />
      )}
      {view.name === 'deleted' && (
        <p role="status" className="text-[1.375rem] leading-snug font-bold">
          {t.me.deleted}
        </p>
      )}
      {view.name === 'error' && (
        <div className="flex flex-col gap-4">
          <FieldError id="me-error">{view.message}</FieldError>
          <Button onClick={() => void load()}>{t.join.details.continue}</Button>
        </div>
      )}
    </FlowShell>
  );
}

function Account({
  locale,
  me,
  saved,
  onEdit,
  onChange,
  onDeleted,
  onLoggedOut,
}: {
  locale: WaitlistLocale;
  me: WaitlistMe;
  saved: boolean;
  onEdit: () => void;
  onChange: (me: WaitlistMe) => void;
  onDeleted: () => void;
  onLoggedOut: () => void;
}) {
  const t = waitlistStrings(locale);
  const [busy, setBusy] = useState<'news' | 'delete' | 'logout' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [origin, setOrigin] = useState('');
  const confirmHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (confirming) confirmHeading.current?.focus();
  }, [confirming]);

  const business = me.signupRole === 'merchant_owner' && me.businessName !== null;
  const signup = me.signups.find((s) => s.role === me.signupRole) ?? me.signups[0];
  const place = findBarangay(me.barangayCode)?.name ?? '';
  const numberLine =
    signup?.role === 'merchant_owner' && siteConfig.foundingOfferEnabled
      ? t.me.foundingMerchant
      : t.me.earlyBird;
  const next = business
    ? t.me.business.next
    : siteConfig.openByBarangay && place
      ? fill(t.me.customer.next, { barangay: place })
      : t.me.nextCitywide;

  const counts = me.barangayCount;
  const min = siteConfig.barangayCountMinimum;
  const countLine =
    !counts || !place
      ? null
      : business
        ? counts.customers >= min
          ? fill(t.me.business.count, { count: counts.customers, barangay: place })
          : null
        : siteConfig.openByBarangay && counts.people >= min
          ? fill(t.me.customer.count, { count: counts.people, barangay: place })
          : null;

  const open = me.surveys.filter((s) => s.state !== 'completed');
  const questionsLabel = open.some((s) => s.state === 'started')
    ? t.me.finishQuestions
    : t.me.questions;

  const link =
    me.shareCode && origin ? shareLink(siteConfig.siteUrl, origin, locale, me.shareCode) : '';

  async function run<T>(what: 'news' | 'delete' | 'logout', task: () => Promise<T>) {
    setBusy(what);
    setError(null);
    try {
      return await task();
    } catch (err) {
      setError(errorMessage(t, err));
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function toggleNews() {
    const next = await run('news', () => api.waitlist.setNews({ news: !me.news }));
    if (next) onChange(next);
  }

  async function remove() {
    const done = await run('delete', async () => {
      await api.waitlist.deleteAccount();
      return true;
    });
    if (done) onDeleted();
  }

  async function logout() {
    // Signed out on this device even if the server can't be reached; the cookies expire anyway.
    await run('logout', () => api.auth.logout());
    onLoggedOut();
  }

  return (
    <div className="flex flex-col gap-6">
      <Boat
        placed={PLANK_COUNT}
        label={fill(t.boat.label, { placed: PLANK_COUNT, total: PLANK_COUNT })}
        className="mx-auto"
      />
      {saved && (
        <p
          role="status"
          className="rounded-[var(--radius-card)] bg-sky-pale px-4 py-3 font-semibold"
        >
          {t.me.saved}
        </p>
      )}
      <div className="flex flex-col gap-4">
        <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
          {business && me.businessName
            ? fill(t.me.business.heading, { business: me.businessName })
            : fill(t.me.customer.heading, { name: me.firstName })}
        </h1>
        {signup && (
          <p className="self-start rounded-full bg-sky-pale px-4 py-1.5 font-semibold">
            {fill(numberLine, { n: signup.number })}
          </p>
        )}
        <p>{next}</p>
        {countLine && <p>{countLine}</p>}
      </div>

      {link && (
        <ShareBox
          t={t}
          label={business ? t.me.business.share : t.me.customer.share}
          link={link}
          text={shareText(t, siteConfig.openByBarangay, link)}
          onTap={() => track('share_tapped', { role: me.signupRole, barangayCode: barangayOf(me) })}
        />
      )}

      {open.length > 0 && (
        <ButtonLink href={questionsPath(locale)} variant="secondary" full>
          {questionsLabel}
        </ButtonLink>
      )}

      <section className="flex flex-col gap-4 border-t border-line pt-6">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.95rem] text-ink/75">{t.me.number}</p>
            <p className="font-semibold">{me.phoneMasked}</p>
          </div>
          <Button variant="secondary" onClick={onEdit} className={ROW_BUTTON}>
            {t.me.edit}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.95rem] text-ink/75">{t.me.news}</p>
            <p className="font-semibold" aria-live="polite">
              {me.news ? t.me.newsOn : t.me.newsOff}
            </p>
          </div>
          <Button
            variant="secondary"
            className={ROW_BUTTON}
            onClick={() => void toggleNews()}
            disabled={busy !== null}
            aria-busy={busy === 'news'}
          >
            {me.news ? t.me.newsStop : t.me.newsStart}
          </Button>
        </div>
        <FieldError id="me-action-error">{error}</FieldError>
      </section>

      <section className="flex flex-col gap-3 border-t border-line pt-6">
        {confirming ? (
          <div
            role="group"
            aria-labelledby="delete-title"
            className="flex flex-col gap-3 rounded-[var(--radius-card)] border-2 border-ink p-4"
          >
            <h2
              id="delete-title"
              ref={confirmHeading}
              tabIndex={-1}
              className="text-xl font-bold outline-none"
            >
              {t.me.deleteConfirmTitle}
            </h2>
            <p>{t.me.deleteConfirmBody}</p>
            <Button
              full
              onClick={() => void remove()}
              disabled={busy !== null}
              aria-busy={busy === 'delete'}
            >
              {t.me.deleteConfirm}
            </Button>
            <Button
              variant="secondary"
              full
              onClick={() => setConfirming(false)}
              disabled={busy !== null}
            >
              {t.me.cancel}
            </Button>
          </div>
        ) : null}
        {/* Account actions stay quiet: text buttons, still full-size tap targets. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <button
            type="button"
            onClick={() => void logout()}
            disabled={busy !== null}
            aria-busy={busy === 'logout'}
            className={QUIET_BUTTON}
          >
            {t.me.logout}
          </button>
          {!confirming && (
            <button type="button" onClick={() => setConfirming(true)} className={QUIET_BUTTON}>
              {t.me.delete}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
