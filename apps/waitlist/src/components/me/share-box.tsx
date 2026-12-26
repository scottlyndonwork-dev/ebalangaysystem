'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import { useId, useState } from 'react';
import { facebookShareUrl } from '@/lib/share';
import { Button } from '../button';

/** The phone's own share sheet; Facebook and Copy link when there is none or it fails. */
export function ShareBox({
  t,
  label,
  link,
  text,
  onTap,
}: {
  t: WaitlistResources;
  label: string;
  link: string;
  text: string;
  /** Counts share_tapped. */
  onTap?: () => void;
}) {
  const [fallback, setFallback] = useState(false);
  const [copied, setCopied] = useState(false);
  const linkId = useId();

  async function share() {
    onTap?.();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        // Closing the sheet is a choice, not a failure.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    setFallback(true);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // No clipboard access: the link is selected in its field for a manual copy.
      document.querySelector<HTMLInputElement>(`[id="${linkId}"]`)?.select();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Button full onClick={() => void share()}>
        {label}
      </Button>
      {fallback && (
        <div className="flex flex-col gap-3">
          <label htmlFor={linkId} className="sr-only">
            {t.me.copyLink}
          </label>
          <input
            id={linkId}
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-12 w-full rounded-[var(--radius-card)] border border-control bg-white px-3 text-base"
          />
          <div className="grid grid-cols-2 gap-3">
            <a
              href={facebookShareUrl(link)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center rounded-[var(--radius-card)] border border-control bg-white px-3 text-center font-semibold hover:bg-sky-pale"
            >
              {t.me.shareFacebook}
            </a>
            <Button variant="secondary" onClick={() => void copy()}>
              {t.me.copyLink}
            </Button>
          </div>
          <p role="status" className="min-h-6 font-semibold">
            {copied ? t.me.copied : ''}
          </p>
        </div>
      )}
    </div>
  );
}
