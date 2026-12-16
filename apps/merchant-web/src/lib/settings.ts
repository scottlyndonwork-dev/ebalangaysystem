import type { BadgeProgress } from '@ebalangay/shared';

/** Store settings pages, in menu order. */
export const SETTINGS_TABS = ['profile', 'hours', 'delivery', 'ordering', 'performance'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export const isSettingsTab = (s: string): s is SettingsTab =>
  (SETTINGS_TABS as readonly string[]).includes(s);

export const settingsPath = (storeId: string, tab: SettingsTab): string =>
  `/s/${storeId}/settings/${tab}`;

const ADVANCE_HOURS = [0, 2, 4, 12, 24, 48, 72];

/** Common lead times, plus the one the store already has. */
export const advanceHourChoices = (current: number): number[] =>
  [...new Set([...ADVANCE_HOURS, current])].sort((a, b) => a - b);

type BadgeRule = BadgeProgress['rules'][number];

/** Badge numbers as people read them: 450 → "4.50", 9555 → "95.5%", 30 → "30". */
export function formatRuleNumber(rule: BadgeRule['rule'], n: number): string {
  if (rule === 'rating') return (n / 100).toFixed(2);
  // Rounded down, so 94.99% never reads as the 95% target.
  if (rule === 'completion') return `${Math.floor(n / 10) / 10}%`;
  return String(n);
}

/** How far along, 0-100. Reads 100 only when the rule is met. */
export function rulePercent({ value, target, met }: Omit<BadgeRule, 'rule'>): number {
  if (met) return 100;
  if (!value || target <= 0) return 0;
  return Math.min(99, Math.floor((value / target) * 100));
}
