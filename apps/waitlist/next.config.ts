import path from 'node:path';
import type { NextConfig } from 'next';
import { siteConfig } from './site.config';
import { emptyConfigValues } from './src/lib/config-check';

const empty = emptyConfigValues(siteConfig);
if (empty.length) {
  console.warn(
    `\n[waitlist] site.config.ts values still empty; their fallbacks will show:\n  - ${empty.join('\n  - ')}\n`,
  );
}

const securityHeaders = [
  // Facebook and Messenger open links in their own browsers; nothing needs to frame this site.
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const config: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
};

export default config;
