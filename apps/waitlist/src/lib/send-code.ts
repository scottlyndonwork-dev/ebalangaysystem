import type { WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import { api } from './api';
import { resendWait } from './messages';
import { savePending } from './pending';
import { toE164 } from './phone';
import { turnstileToken } from './turnstile';

/**
 * Sends a code and remembers the number for the code screen. A refusal because a code was
 * sent moments ago still counts as sent: that code is on its way, so go on to the code screen.
 */
export async function sendCode(opts: {
  digits: string;
  role: WaitlistRole;
  locale: WaitlistLocale;
  mode: 'join' | 'login';
  botBox: HTMLElement;
}): Promise<void> {
  const remember = (seconds: number) =>
    savePending({
      digits: opts.digits,
      role: opts.role,
      mode: opts.mode,
      resendAt: Date.now() + seconds * 1000,
    });
  try {
    const token = await turnstileToken(opts.botBox);
    const res = await api.waitlist.requestCode({
      phone: toE164(opts.digits) ?? '',
      turnstileToken: token,
      locale: opts.locale,
    });
    remember(res.resendAfterSeconds);
  } catch (err) {
    const wait = resendWait(err);
    if (wait === null) throw err;
    remember(wait);
  }
}
