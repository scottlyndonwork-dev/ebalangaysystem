import type { SiteConfig } from '../../site.config';

/** Keys still empty (or off), so the build can say which fallbacks the public will see. */
export function emptyConfigValues(c: SiteConfig): string[] {
  const empty: string[] = [];
  const text = [
    'openingDate',
    'promoPermitNumber',
    'facebookUrl',
    'contactEmail',
    'legalName',
    'siteUrl',
  ] as const;
  for (const key of text) if (!c[key].trim()) empty.push(key);
  if (!c.foundingOfferEnabled) empty.push('foundingOfferEnabled (off)');
  if (!c.bisayaEnabled) empty.push('bisayaEnabled (off)');
  if (c.team.length === 0) empty.push('team');
  return empty;
}
