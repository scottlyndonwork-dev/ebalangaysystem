import { Button } from '@ebalangay/ui-web';
import { CircleCheck, CircleDashed } from 'lucide-react';
import Link from 'next/link';
import type { Application } from '@/lib/application';
import { APPLY_STEPS, applyPath } from '@/lib/apply';
import { formatDate } from '@/lib/format';
import { getLocale, getT } from '@/lib/locale';
import { SubmitApplication } from './submit-application';

/** Check and send, then: under review, needs changes (with our reasons), or approved. */
export async function ApplicationStatus({ app }: { app: Application }) {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { profile, documents, done } = app;

  const toStore = (
    <Button asChild variant="outline" className="self-start">
      <Link href={`/s/${profile.id}/dashboard`}>{t('merchant:apply.status.goToStore')}</Link>
    </Button>
  );
  if (profile.status === 'suspended' || profile.status === 'deactivated') {
    return (
      <div className="flex flex-col gap-4">
        <p>{t(`merchant:storeStatus.${profile.status}`)}</p>
        {toStore}
      </div>
    );
  }
  if (profile.status === 'pending_review' || profile.status === 'active') {
    const key = profile.status === 'active' ? 'active' : 'pending';
    return (
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t(`merchant:apply.status.${key}Title`)}</h2>
        <p className="font-medium">{profile.name}</p>
        <p className="text-sm text-muted-foreground">{t(`merchant:apply.status.${key}Body`)}</p>
        {key === 'pending' && profile.applicationSubmittedAt ? (
          <p className="text-sm text-muted-foreground">
            {t('merchant:apply.status.sentOn', {
              date: formatDate(profile.applicationSubmittedAt, locale),
            })}
          </p>
        ) : null}
        {toStore}
      </div>
    );
  }

  const rejected = profile.status === 'rejected';
  const refused = documents.filter((d) => d.status === 'rejected');
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-semibold">
          {t(`merchant:apply.status.${rejected ? 'rejected' : 'draft'}Title`)}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(`merchant:apply.status.${rejected ? 'rejected' : 'draft'}Body`)}
        </p>
      </div>
      {rejected && (profile.applicationReviewNote || refused.length) ? (
        <section className="rounded-md bg-danger-soft px-4 py-3 text-sm">
          <h3 className="font-semibold">{t('merchant:apply.status.reason')}</h3>
          {profile.applicationReviewNote ? <p>{profile.applicationReviewNote}</p> : null}
          {refused.length ? (
            <ul className="mt-2 list-disc pl-5">
              {refused.map((d) => (
                <li key={d.id}>
                  {t(`merchant:apply.documents.types.${d.type}`)}
                  {d.notes ? `: ${d.notes}` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <ul className="divide-y rounded-lg border">
        {APPLY_STEPS.map((s) => {
          const isDone = done.includes(s);
          const Icon = isDone ? CircleCheck : CircleDashed;
          return (
            <li key={s}>
              <Link
                href={applyPath(profile.id, s)}
                className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted"
              >
                <Icon
                  aria-hidden
                  className={isDone ? 'size-5 text-primary' : 'size-5 text-muted-foreground'}
                />
                <span className="font-medium">{t(`merchant:apply.steps.${s}`)}</span>
                <span className="ml-auto text-muted-foreground">
                  {t(`merchant:apply.status.${isDone ? 'done' : 'todo'}`)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {done.includes('location') && !profile.zoneId ? (
        <p className="rounded-md bg-accent-soft px-4 py-3 text-sm">
          {t('merchant:apply.status.outsideZone')}
        </p>
      ) : null}
      <SubmitApplication
        storeId={profile.id}
        ready={APPLY_STEPS.every((s) => done.includes(s))}
        again={rejected}
      />
    </div>
  );
}
