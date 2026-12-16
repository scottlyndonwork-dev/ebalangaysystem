import type { BadgeProgress, MerchantProfile } from '@ebalangay/shared';
import { cn } from '@ebalangay/ui-web';
import { getT } from '@/lib/locale';
import { formatRuleNumber, rulePercent } from '@/lib/settings';
import { SettingsCard } from './settings-card';

export async function Performance({
  store,
  badge,
}: {
  store: MerchantProfile;
  badge: BadgeProgress;
}) {
  const t = await getT();
  const seconds = store.avgResponseSeconds;
  return (
    <>
      <SettingsCard
        title={t('merchant:settings.response.title')}
        hint={t('merchant:settings.response.hint')}
      >
        <p className={cn('text-2xl font-semibold', seconds === null && 'text-muted-foreground')}>
          {seconds === null
            ? t('merchant:settings.response.none')
            : seconds < 60
              ? t('merchant:settings.response.underMinute')
              : t('merchant:settings.response.minutes', { count: Math.round(seconds / 60) })}
        </p>
      </SettingsCard>
      <SettingsCard
        title={t('merchant:settings.badge.title')}
        hint={
          badge.verifiedBadge
            ? t('merchant:settings.badge.have')
            : t('merchant:settings.badge.hint')
        }
      >
        <ul className="flex flex-col gap-4">
          {badge.rules.map((r) => (
            <li key={r.rule} className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                <span className="font-medium">
                  {t(`merchant:settings.badge.rules.${r.rule}`, {
                    days: r.rule === 'active_days' ? badge.activeWindowDays : badge.windowDays,
                  })}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {t('merchant:settings.badge.progress', {
                    value: r.value === null ? '–' : formatRuleNumber(r.rule, r.value),
                    target: formatRuleNumber(r.rule, r.target),
                  })}
                  {' · '}
                  {r.met ? t('merchant:settings.badge.met') : t('merchant:settings.badge.notMet')}
                </span>
              </div>
              <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn('h-full rounded-full', r.met ? 'bg-primary' : 'bg-accent')}
                  style={{ width: `${rulePercent(r)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">{t('merchant:settings.badge.weekly')}</p>
      </SettingsCard>
    </>
  );
}
