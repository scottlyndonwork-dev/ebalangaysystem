import { waitlistStrings, type WaitlistLocale } from '@ebalangay/i18n/waitlist';
import type { WaitlistRole } from '@ebalangay/shared';
import { waitlistColors } from '@ebalangay/shared/design';
import { ImageResponse } from 'next/og';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLANKS } from './boat';

let mark: string | undefined;
/** The header logo as a data URL; share cards are drawn at build time from the app folder. */
const logoMark = () =>
  (mark ??= `data:image/png;base64,${readFileSync(join(process.cwd(), 'public/brand/logo-mark.png')).toString('base64')}`);

export const shareImageSize = { width: 1200, height: 630 };
export const shareImageType = 'image/png';

export const shareImageAlt = (locale: WaitlistLocale, role: WaitlistRole) => {
  const t = waitlistStrings(locale);
  const h = t.landing.hero;
  return role === 'merchant_owner'
    ? t.landing.card.business.title
    : `${h.headlineBefore}${h.headlineHighlight}${h.headlineAfter}`;
};

/** The share card for a landing page: wordmark, headline, opening line and the finished boat. */
export function shareImage(locale: WaitlistLocale, role: WaitlistRole) {
  const t = waitlistStrings(locale);
  const c = waitlistColors;
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        background: c.white,
        color: c.ink,
        padding: '64px 72px',
        borderBottom: `24px solid ${c.sky}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          fontSize: 44,
          fontWeight: 700,
          letterSpacing: -1,
        }}
      >
        <img src={logoMark()} width={66} height={88} alt="" />
        {t.meta.siteName}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 40 }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
          <div style={{ display: 'flex', fontSize: 30, color: c.skyDeep, marginBottom: 20 }}>
            {t.hero.label}
          </div>
          <div style={{ display: 'flex', fontSize: 62, lineHeight: 1.1, letterSpacing: -1.5 }}>
            {shareImageAlt(locale, role)}
          </div>
        </div>
        <svg width="360" height="117" viewBox="0 8 320 104">
          {PLANKS.map((p, i) => (
            <path
              key={p.id}
              d={p.d}
              fill={i % 2 ? c.sky : c.skyDeep}
              stroke={c.ink}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      </div>
    </div>,
    shareImageSize,
  );
}
