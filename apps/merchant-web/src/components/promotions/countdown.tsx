'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { useEffect, useState } from 'react';
import { timeLeft } from '@/lib/flash-sales';

/** "Ends in 2h 14m"-style text that ticks every second; `label` takes {{time}}. */
export function Countdown({
  until,
  label,
  doneLabel,
}: {
  until: string;
  /** Translated text with {{time}}. */
  label: (time: string) => string;
  doneLabel: string;
}) {
  const { t } = useTranslation('merchant');
  // Rendered first without a clock so server and browser markup agree.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return <span className="tabular-nums">&nbsp;</span>;
  const left = timeLeft(Date.parse(until), now);
  if (!left) return <span>{doneLabel}</span>;
  const k = 'promotions.time';
  const time =
    left.d > 0
      ? t(`${k}.dh`, left)
      : left.h > 0
        ? t(`${k}.hm`, left)
        : t(`${k}.ms`, { m: left.m, s: String(left.s).padStart(2, '0') });
  return <span className="tabular-nums">{label(time)}</span>;
}
