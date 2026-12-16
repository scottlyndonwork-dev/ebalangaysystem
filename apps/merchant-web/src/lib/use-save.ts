'use client';
import { useCallback, useEffect, useState } from 'react';
import { useErrorText } from './use-error-text';

const SAVED_SHOWN_MS = 5_000;

interface State {
  status: 'idle' | 'saving' | 'saved';
  error: string | null;
}
const IDLE: State = { status: 'idle', error: null };

/** Runs a form's save and keeps what to tell the person about it; see <SaveRow />. */
export function useSave(explain?: (err: unknown) => string | null) {
  const errorText = useErrorText();
  const [state, setState] = useState(IDLE);

  useEffect(() => {
    if (state.status !== 'saved') return;
    // "Saved" must not stay next to answers that are changed afterwards.
    const timer = setTimeout(() => setState(IDLE), SAVED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const fail = useCallback((error: string) => setState({ status: 'idle', error }), []);
  const save = async <T>(fn: () => Promise<T>, onSaved?: (result: T) => void) => {
    setState({ status: 'saving', error: null });
    try {
      const result = await fn();
      setState({ status: 'saved', error: null });
      onSaved?.(result);
    } catch (err) {
      fail(explain?.(err) ?? errorText(err));
    }
  };
  return { ...state, save, fail };
}
export type Saving = ReturnType<typeof useSave>;
