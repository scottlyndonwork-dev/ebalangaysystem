'use client';
/**
 * New-order sound and browser notifications. Browsers only allow sound after the person has
 * clicked or typed on the page, so the first click anywhere unlocks it. Notifications only show
 * while a tab of this site is open (there is no web push).
 */

let audio: AudioContext | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export type NotificationState = NotificationPermission | 'unsupported';

export interface AlertState {
  sound: boolean;
  notifications: NotificationState;
}

let state: AlertState = { sound: false, notifications: 'unsupported' };
const SERVER_STATE: AlertState = { sound: false, notifications: 'unsupported' };

function refresh() {
  const next: AlertState = {
    sound: audio?.state === 'running',
    notifications: 'Notification' in window ? Notification.permission : 'unsupported',
  };
  if (next.sound !== state.sound || next.notifications !== state.notifications) {
    state = next;
    changed();
  }
}

async function unlock(): Promise<void> {
  audio ??= new AudioContext();
  audio.onstatechange = refresh;
  if (audio.state !== 'running') await audio.resume().catch(() => undefined);
  refresh();
}

let armed = false;
/** Unlocks sound on the next click or key press anywhere on the page. */
export function armSoundUnlock(): void {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  refresh();
  const once = () => {
    void unlock();
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
}

/** From a click: turns sound on and asks for notification permission once. */
export async function enableAlerts(): Promise<void> {
  await unlock();
  if ('Notification' in window && Notification.permission === 'default') {
    await Notification.requestPermission().catch(() => undefined);
  }
  refresh();
}

export const subscribeAlerts = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const alertState = () => state;
export const serverAlertState = () => SERVER_STATE;

/** Two short rising tones. False when sound is still locked. */
export function chime(): boolean {
  if (!audio || audio.state !== 'running') return false;
  const start = audio.currentTime;
  for (const [i, freq] of [880, 1320].entries()) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t = start + i * 0.18;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 0.17);
  }
  // Counted on the page so the browser tests can tell a chime played.
  const root = document.documentElement.dataset;
  root.orderChimes = String(Number(root.orderChimes ?? 0) + 1);
  return true;
}

/** A browser notification while the person is looking elsewhere. Clicking it opens `href`. */
export function notify(title: string, body: string, href: string, tag: string): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && document.hasFocus()) return;
  const n = new Notification(title, { body, tag });
  n.onclick = () => {
    window.focus();
    window.location.assign(href);
    n.close();
  };
}
