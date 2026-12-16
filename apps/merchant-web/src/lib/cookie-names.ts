/** Preferences only; session cookies are in session.ts. */
export const LOCALE_COOKIE = 'eb_locale';
export const LAST_STORE_COOKIE = 'eb_store';

export function rememberChoice(name: string, value: string): void {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
}
