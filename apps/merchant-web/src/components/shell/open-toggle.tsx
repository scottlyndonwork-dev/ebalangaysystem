'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantProfile } from '@ebalangay/shared';
import { Button, cn, Dialog, Label, Select, Textarea } from '@ebalangay/ui-web';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { formatDateTime } from '@/lib/format';
import { useErrorText } from '@/lib/use-error-text';
import { useStoreProfile } from './use-store-profile';

const DURATIONS = [
  { value: '30', key: 'minutes30' },
  { value: '60', key: 'hour1' },
  { value: '120', key: 'hours2' },
  { value: '240', key: 'hours4' },
  { value: 'open', key: 'untilResume' },
] as const;

/** "Until I reopen" is stored as a date far in the future. */
const isOpenEnded = (iso: string) => Date.parse(iso) - Date.now() > 365 * 24 * 3_600_000;

type State = 'open' | 'paused' | 'closed';

function stateOf(p: MerchantProfile): State {
  if (p.closedReason === 'paused' || p.closedReason === 'auto_paused') return 'paused';
  // Outside opening hours a running pause still matters more than "closed".
  if (p.pausedUntil && Date.parse(p.pausedUntil) > Date.now()) return 'paused';
  return p.isOpen ? 'open' : 'closed';
}

const DOT: Record<State, string> = {
  open: 'bg-primary',
  paused: 'bg-accent',
  closed: 'bg-muted-foreground',
};

/** Shows whether customers can order now; people who handle orders can pause and resume. */
export function OpenToggle({
  initial,
  canChange,
  locale,
}: {
  initial: MerchantProfile;
  canChange: boolean;
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const profile = useStoreProfile(initial);
  const [open, setOpen] = useState(false);
  // Before approval nobody can order, so there is nothing to pause.
  if (profile.status !== 'active') return null;

  const state = stateOf(profile);
  const label = (
    <>
      <span aria-hidden className={cn('size-2.5 rounded-full', DOT[state])} />
      {t(`openToggle.${state}`)}
    </>
  );
  if (!canChange) {
    return <span className="inline-flex items-center gap-2 px-2 text-sm font-medium">{label}</span>;
  }
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={state === 'paused' ? t('openToggle.resumeTitle') : t('openToggle.pauseTitle')}
      closeLabel={t('common:actions.close')}
      trigger={
        <Button variant="outline" size="sm">
          {label}
        </Button>
      }
    >
      {state === 'paused' ? (
        <ResumeForm profile={profile} locale={locale} onDone={() => setOpen(false)} />
      ) : (
        <PauseForm
          storeId={profile.id}
          note={state === 'closed' ? t('openToggle.closedHint') : null}
          onDone={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

function useStoreChange(storeId: string, onDone: () => void) {
  const qc = useQueryClient();
  return {
    onSuccess: (profile: MerchantProfile) => {
      qc.setQueryData(queryKeys.merchants.detail(storeId), profile);
      onDone();
    },
  };
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}

function PauseForm({
  storeId,
  note,
  onDone,
}: {
  storeId: string;
  note: string | null;
  onDone: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const [duration, setDuration] = useState('60');
  const [message, setMessage] = useState('');
  const pause = useMutation({
    mutationFn: () =>
      api.merchants.pause(storeId, {
        ...(duration === 'open' ? {} : { minutes: Number(duration) }),
        ...(message.trim() ? { message: message.trim() } : {}),
      }),
    ...useStoreChange(storeId, onDone),
  });
  return (
    <div className="flex flex-col gap-4">
      {note ? <p className="text-sm">{note}</p> : null}
      <p className="text-sm text-muted-foreground">{t('openToggle.pauseHint')}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pause-duration">{t('openToggle.duration')}</Label>
        <Select
          id="pause-duration"
          value={duration}
          onValueChange={setDuration}
          options={DURATIONS.map((d) => ({ value: d.value, label: t(`openToggle.${d.key}`) }))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pause-message">{t('openToggle.message')}</Label>
        <Textarea
          id="pause-message"
          value={message}
          maxLength={140}
          placeholder={t('openToggle.messagePlaceholder')}
          onChange={(e) => setMessage(e.target.value)}
        />
      </div>
      {pause.isError ? <ErrorLine>{errorText(pause.error)}</ErrorLine> : null}
      <Button disabled={pause.isPending} onClick={() => pause.mutate()}>
        {t('openToggle.pause')}
      </Button>
    </div>
  );
}

function ResumeForm({
  profile,
  locale,
  onDone,
}: {
  profile: MerchantProfile;
  locale: Locale;
  onDone: () => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const errorText = useErrorText();
  const resume = useMutation({
    mutationFn: () => api.merchants.resume(profile.id),
    ...useStoreChange(profile.id, onDone),
  });
  const { pausedUntil, pauseMessage, autoPausedReason } = profile;
  const reason = pausedUntil
    ? isOpenEnded(pausedUntil)
      ? t('openToggle.pausedOpenEnded')
      : t('openToggle.pausedUntil', { time: formatDateTime(pausedUntil, locale) })
    : autoPausedReason
      ? t('openToggle.autoPaused')
      : null;
  return (
    <div className="flex flex-col gap-4">
      {reason ? <p className="text-sm">{reason}</p> : null}
      {pauseMessage ? (
        <p className="text-sm text-muted-foreground">
          {t('openToggle.shownMessage', { message: pauseMessage })}
        </p>
      ) : null}
      {resume.isError ? <ErrorLine>{errorText(resume.error)}</ErrorLine> : null}
      <Button disabled={resume.isPending} onClick={() => resume.mutate()}>
        {t('openToggle.resume')}
      </Button>
    </div>
  );
}
