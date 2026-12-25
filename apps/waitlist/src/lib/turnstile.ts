/**
 * Cloudflare Turnstile. Create the widget in Invisible mode in the Cloudflare dashboard. It is
 * loaded only when a site key is set, and only once someone starts typing a number, so the
 * landing page stays light. If Cloudflare ever needs a tap, the widget shows in `container`.
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface Turnstile {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  execute(id: string): void;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;

export function preloadTurnstile(): void {
  if (!SITE_KEY || loading || typeof document === 'undefined') return;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('no turnstile'));
    s.onerror = () => {
      loading = null;
      reject(new Error('turnstile failed to load'));
    };
    document.head.appendChild(s);
  });
}

/** A fresh token, or undefined when no site key is set (development). */
export async function turnstileToken(container: HTMLElement): Promise<string | undefined> {
  if (!SITE_KEY) return undefined;
  preloadTurnstile();
  const ts = await (loading as Promise<Turnstile>);
  const box = document.createElement('div');
  container.appendChild(box);
  return new Promise<string>((resolve, reject) => {
    const id = ts.render(box, {
      sitekey: SITE_KEY,
      appearance: 'interaction-only',
      execution: 'execute',
      callback: (token: string) => {
        resolve(token);
        ts.remove(id);
        box.remove();
      },
      'error-callback': () => {
        reject(new Error('turnstile error'));
        ts.remove(id);
        box.remove();
      },
    });
    ts.execute(id);
  });
}
