import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getLocale, getT } from '@/lib/locale';
import { Providers } from '@/components/providers';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const brand = (await getT())('merchant:brand');
  return { title: { default: brand, template: `%s · ${brand}` }, robots: { index: false } };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body className="min-h-dvh antialiased">
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  );
}
