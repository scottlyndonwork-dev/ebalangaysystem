import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import { RootDocument } from '@/components/root-document';
import { metadataBase } from '@/lib/metadata';

const t = waitlistStrings('ceb');

export const metadata: Metadata = {
  metadataBase,
  title: { default: t.meta.customerTitle, template: `%s · ${t.meta.siteName}` },
  description: t.meta.customerDescription,
  // Home screen on iPhone: opens full screen with the eBalangay name under the icon.
  appleWebApp: { capable: true, title: t.meta.siteName, statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function Layout({ children }: { children: ReactNode }) {
  return <RootDocument lang="ceb">{children}</RootDocument>;
}
