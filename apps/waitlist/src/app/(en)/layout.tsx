import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import { RootDocument } from '@/components/root-document';

const t = waitlistStrings('en');

export const metadata: Metadata = {
  title: { default: t.meta.customerTitle, template: `%s · ${t.meta.siteName}` },
  description: t.meta.customerDescription,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return <RootDocument lang="en">{children}</RootDocument>;
}
