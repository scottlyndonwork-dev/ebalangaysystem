import {
  OUTSIDE_BUTUAN,
  type WaitlistEventInput,
  type WaitlistEventName,
  type WaitlistMe,
  type WaitlistRole,
} from '@ebalangay/shared';
import { APP_PLATFORM } from './api';
import { readAttribution } from './pending';

/**
 * Anonymous funnel events. A visit is a random id kept in this tab only, with the first visit's
 * utm_source and utm_campaign, so steps after sign-up still carry them. Never a name, number or
 * account id; question_answered carries the question id only. Failures are ignored.
 */

interface Visit {
  id: string;
  source?: string;
  campaign?: string;
}

const KEY = 'eb_wl_visit';
let memory: Visit | null = null;

function visit(): Visit {
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return (memory = JSON.parse(raw) as Visit);
  } catch {
    // Unreadable: start a new visit.
  }
  const attribution = readAttribution();
  memory = {
    id: crypto.randomUUID(),
    source: attribution?.source,
    campaign: attribution?.campaign,
  };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Private mode: the visit lasts as long as the page.
  }
  return memory;
}

export interface TrackExtra {
  role?: WaitlistRole;
  barangayCode?: string;
  questionId?: string;
}

/** The barangay dimension of an account: its code, "outside", or none before details. */
export const barangayOf = (me: Pick<WaitlistMe, 'barangayCode' | 'outsideCity'> | null) =>
  me?.barangayCode ?? (me?.outsideCity ? OUTSIDE_BUTUAN : undefined);

export function track(name: WaitlistEventName, extra: TrackExtra = {}): void {
  if (typeof window === 'undefined' || !navigator.onLine) return;
  const v = visit();
  const body: WaitlistEventInput = {
    sessionId: v.id,
    name,
    ...(extra.role ? { role: extra.role } : {}),
    ...(v.source ? { source: v.source } : {}),
    ...(v.campaign ? { campaign: v.campaign } : {}),
    ...(extra.barangayCode ? { barangayCode: extra.barangayCode } : {}),
    ...(extra.questionId ? { questionId: extra.questionId } : {}),
  };
  try {
    // keepalive: still sent when the tap navigates away.
    void fetch('/api/v1/waitlist/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-app-platform': APP_PLATFORM },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Measuring never gets in the way.
  }
}

/** For tests. */
export function resetVisit(): void {
  memory = null;
}
