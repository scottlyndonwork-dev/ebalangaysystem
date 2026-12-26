import type { WaitlistAttribution, WaitlistRole } from '@ebalangay/shared';

/**
 * The number a code was just sent to, kept for this tab only so the code screen and "Change
 * number" have it. Cleared once the code is right.
 */
export interface PendingCode {
  digits: string;
  role: WaitlistRole;
  /** Epoch ms when a new code may be asked for. */
  resendAt: number;
  mode: 'join' | 'login';
}

const PENDING = 'eb_wl_pending';
const ATTRIBUTION = 'eb_wl_attr';

function read<T>(storage: Storage | undefined, key: string): T | null {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const session = () => (typeof window === 'undefined' ? undefined : window.sessionStorage);
const local = () => (typeof window === 'undefined' ? undefined : window.localStorage);

export const readPending = () => read<PendingCode>(session(), PENDING);
export const savePending = (p: PendingCode) => session()?.setItem(PENDING, JSON.stringify(p));
export const clearPending = () => session()?.removeItem(PENDING);

/** utm_source, utm_campaign and ?ref from the first visit; later visits don't replace them. */
export function rememberAttribution(search: string): void {
  try {
    if (local()?.getItem(ATTRIBUTION)) return;
    const q = new URLSearchParams(search);
    const value: WaitlistAttribution = {
      source: q.get('utm_source')?.slice(0, 64) || undefined,
      campaign: q.get('utm_campaign')?.slice(0, 64) || undefined,
      ref: /^[A-Za-z0-9]{4,16}$/.test(q.get('ref') ?? '') ? (q.get('ref') ?? undefined) : undefined,
    };
    if (value.source || value.campaign || value.ref) {
      local()?.setItem(ATTRIBUTION, JSON.stringify(value));
    }
  } catch {
    // Storage may be blocked (private mode); attribution is optional.
  }
}
export const readAttribution = () => read<WaitlistAttribution>(local(), ATTRIBUTION) ?? undefined;
export const clearAttribution = () => local()?.removeItem(ATTRIBUTION);

/**
 * "You're already on the list. Welcome back." Set once the code is right, shown by whichever
 * page comes next (details, questions or the account page), then forgotten.
 */
const WELCOME = 'eb_wl_welcome';
export const markWelcomeBack = () => session()?.setItem(WELCOME, '1');
export function takeWelcomeBack(): boolean {
  const s = session();
  const on = s?.getItem(WELCOME) === '1';
  if (on) s?.removeItem(WELCOME);
  return on;
}
