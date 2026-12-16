import 'server-only';
import { isLocale, type Locale, pickLocale } from '@ebalangay/i18n';
import { getServerT } from '@ebalangay/i18n/server';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE } from './locale-cookie';

export async function getLocale(): Promise<Locale> {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(saved)) return saved;
  const accepted = (await headers()).get('accept-language') ?? '';
  return pickLocale(accepted.split(',').map((t) => t.split(';')[0]?.trim() ?? ''));
}

export async function getT() {
  return getServerT(await getLocale());
}
