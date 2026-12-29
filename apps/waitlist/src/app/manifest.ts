import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import type { MetadataRoute } from 'next';

/**
 * Makes the site installable ("Install app" in Chrome and Edge, "Add to Home Screen" on
 * Android). It opens on the customer page in its own window, with shortcuts to the account
 * page and the business waitlist. Nothing is cached offline: every screen needs the server.
 */
export default function manifest(): MetadataRoute.Manifest {
  const t = waitlistStrings('en');
  return {
    id: '/',
    name: t.meta.siteName,
    short_name: t.meta.siteName,
    description: t.meta.customerDescription,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    lang: 'en-PH',
    categories: ['shopping', 'food', 'business'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: t.pwa.account,
        url: '/me',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
      {
        name: t.pwa.business,
        url: '/negosyo',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}
