import { waitlistEventInputSchema } from '@ebalangay/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ APP_PLATFORM: 'waitlist' }));

const storage = () => {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
const local = storage();
const session = storage();
vi.stubGlobal('localStorage', local);
vi.stubGlobal('sessionStorage', session);
vi.stubGlobal('window', { localStorage: local, sessionStorage: session });
const nav = { onLine: true };
vi.stubGlobal('navigator', nav);
const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
vi.stubGlobal('fetch', fetchMock);

const sent = () =>
  fetchMock.mock.calls.map((c) => {
    const init = (c as unknown as [string, RequestInit])[1];
    return JSON.parse(String(init.body)) as Record<string, unknown>;
  });

const load = async () => {
  vi.resetModules();
  return import('./track');
};

beforeEach(() => {
  local.m.clear();
  session.m.clear();
  fetchMock.mockClear();
  nav.onLine = true;
});

describe('track', () => {
  it('sends valid anonymous events with one visit id and the first visit source', async () => {
    local.m.set(
      'eb_wl_attr',
      JSON.stringify({ source: 'facebook', campaign: 'launch', ref: 'AB12' }),
    );
    const { track } = await load();
    track('landing_viewed', { role: 'customer' });
    // Signing up clears the stored attribution; later steps keep the visit's source.
    local.m.clear();
    track('question_answered', {
      role: 'customer',
      questionId: 'orders30',
      barangayCode: 'outside',
    });

    const [a, b] = sent();
    expect(a).toMatchObject({
      name: 'landing_viewed',
      role: 'customer',
      source: 'facebook',
      campaign: 'launch',
    });
    expect(b).toMatchObject({
      name: 'question_answered',
      questionId: 'orders30',
      source: 'facebook',
    });
    expect(a?.sessionId).toBe(b?.sessionId);
    // The referral code is for sign-up only, never in events.
    expect(JSON.stringify(sent())).not.toContain('AB12');
    for (const body of sent()) expect(waitlistEventInputSchema.safeParse(body).success).toBe(true);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.keepalive).toBe(true);
  });

  it('sends nothing offline and never throws', async () => {
    const { track } = await load();
    nav.onLine = false;
    track('share_tapped');
    expect(fetchMock).not.toHaveBeenCalled();
    nav.onLine = true;
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error('down')));
    expect(() => track('share_tapped')).not.toThrow();
  });

  it('maps an account to its barangay dimension', async () => {
    const { barangayOf } = await load();
    expect(barangayOf({ barangayCode: '1630400001', outsideCity: null })).toBe('1630400001');
    expect(barangayOf({ barangayCode: null, outsideCity: 'Cabadbaran' })).toBe('outside');
    expect(barangayOf(null)).toBeUndefined();
  });
});
