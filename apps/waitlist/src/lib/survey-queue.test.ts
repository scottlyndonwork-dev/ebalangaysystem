import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const answerSurvey = vi.fn();
vi.mock('./api', () => ({ api: { waitlist: { answerSurvey } } }));

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
const nav = { onLine: true };
vi.stubGlobal('navigator', nav);

/** A fresh module each time: the queue keeps a copy in memory. */
const load = async () => {
  vi.resetModules();
  return import('./survey-queue');
};

// The first import compiles the module; on a busy machine that alone can pass 5 s.
beforeAll(() => import('./survey-queue'), 30_000);

beforeEach(() => {
  store.clear();
  answerSurvey.mockReset();
  nav.onLine = true;
});

describe('survey answer queue', () => {
  it('sends answers in order and empties the queue', async () => {
    const q = await load();
    answerSurvey.mockResolvedValue({});
    q.enqueueAnswer({ role: 'customer', questionId: 'orders30', value: 'none' });
    q.enqueueAnswer({ role: 'customer', questionId: 'lastOrder', value: null });
    expect(await q.flushAnswers()).toBe('saved');
    expect(answerSurvey.mock.calls.map((c) => c[1])).toEqual(['orders30', 'lastOrder']);
    expect(q.hasQueuedAnswers()).toBe(false);
  });

  it('keeps answers while offline, survives a reload, and sends them once back', async () => {
    let q = await load();
    nav.onLine = false;
    q.enqueueAnswer({ role: 'customer', questionId: 'orders30', value: 'none' });
    expect(await q.flushAnswers()).toBe('offline');
    expect(answerSurvey).not.toHaveBeenCalled();
    // A later call is not stuck on the earlier result.
    expect(await q.flushAnswers()).toBe('offline');

    q = await load();
    nav.onLine = true;
    answerSurvey.mockResolvedValue({});
    expect(q.hasQueuedAnswers()).toBe(true);
    expect(await q.flushAnswers()).toBe('saved');
    expect(q.hasQueuedAnswers()).toBe(false);
  });

  it('keeps the answer on a network or server failure, drops one the API refuses', async () => {
    const q = await load();
    // The same module copy the queue uses, so its error checks recognise these.
    const { ApiClientError, NETWORK_ERROR } = await import('@ebalangay/api-client/core');
    answerSurvey.mockRejectedValueOnce(new ApiClientError(NETWORK_ERROR, 'down', null));
    q.enqueueAnswer({ role: 'customer', questionId: 'orders30', value: 'none' });
    expect(await q.flushAnswers()).toBe('offline');
    answerSurvey.mockRejectedValueOnce(new ApiClientError('INTERNAL', 'oops', 500));
    expect(await q.flushAnswers()).toBe('failed');
    expect(q.hasQueuedAnswers()).toBe(true);
    answerSurvey.mockRejectedValueOnce(new ApiClientError('VALIDATION_FAILED', 'no', 400));
    expect(await q.flushAnswers()).toBe('saved');
    expect(q.hasQueuedAnswers()).toBe(false);
  });

  it('replaces a waiting answer to the same question with the newer one', async () => {
    const q = await load();
    nav.onLine = false;
    q.enqueueAnswer({ role: 'customer', questionId: 'problems', value: ['scam'] });
    q.enqueueAnswer({ role: 'customer', questionId: 'problems', value: ['none'] });
    nav.onLine = true;
    answerSurvey.mockResolvedValue({});
    await q.flushAnswers();
    expect(answerSurvey).toHaveBeenCalledTimes(1);
    expect(answerSurvey.mock.calls[0]?.[2]).toEqual({ value: ['none'] });
  });
});
