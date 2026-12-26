import { isApiClientError } from '@ebalangay/api-client/core';
import type { SurveyAnswer, SurveyRole } from '@ebalangay/shared';
import { api } from './api';
import { isOffline } from './messages';

/** Answers not yet saved by the API. Kept in this browser so going offline loses nothing. */
const KEY = 'eb_wl_survey_queue';

export type QueuedAnswer = { role: SurveyRole; questionId: string; value: SurveyAnswer };
type Queued = QueuedAnswer & { id: string };

/** This page's copy; storage only carries it across reloads (and may be unavailable). */
let memory: Queued[] | null = null;

function read(): Queued[] {
  if (memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    memory = Array.isArray(parsed) ? (parsed as Queued[]) : [];
  } catch {
    memory = [];
  }
  return memory;
}

function write(items: Queued[]) {
  memory = items;
  try {
    if (items.length) localStorage.setItem(KEY, JSON.stringify(items));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode or full storage: answers still go out while the page stays open.
  }
}

export function enqueueAnswer(item: QueuedAnswer) {
  // A newer answer to the same question replaces one still waiting.
  const rest = read().filter((q) => !(q.role === item.role && q.questionId === item.questionId));
  write([...rest, { ...item, id: crypto.randomUUID() }]);
}

export const hasQueuedAnswers = () => read().length > 0;

/** After the account is deleted or the person logs out: nothing of theirs stays here. */
export const clearQueuedAnswers = () => write([]);

export type FlushResult = 'saved' | 'offline' | 'failed';

let running: Promise<FlushResult> | null = null;

/**
 * Sends waiting answers in order. Stops at the first network or server failure and keeps the
 * rest; an answer the API refuses outright (no longer asked, questions finished) is dropped.
 * Calls made while a send is running share it.
 */
export function flushAnswers(): Promise<FlushResult> {
  // Cleared in .finally, which always runs after this assignment (even if drain returns at once).
  running ??= drain().finally(() => {
    running = null;
  });
  return running;
}

async function drain(): Promise<FlushResult> {
  for (let item = read()[0]; item; item = read()[0]) {
    // Say so at once instead of after the client's retries; the 'online' event resumes.
    if (!navigator.onLine) return 'offline';
    try {
      await api.waitlist.answerSurvey(item.role, item.questionId, { value: item.value });
    } catch (err) {
      if (isOffline(err)) return 'offline';
      const status = (isApiClientError(err) ? err.status : null) ?? 500;
      if (status >= 500 || status === 429 || status === 401) return 'failed';
    }
    // Removed by id: a newer answer queued meanwhile has its own and goes next.
    const sent = item.id;
    write(read().filter((q) => q.id !== sent));
  }
  return 'saved';
}
