import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import '../app/globals.css';

// Downloaded at build and served from this site. latin-ext carries ₱ (U+20B1); browsers fetch it
// only for pages that show one.
const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '600', '700'],
  display: 'swap',
  variable: '--font-inter',
});

export function RootDocument({ lang, children }: { lang: 'en' | 'ceb'; children: ReactNode }) {
  return (
    <html lang={lang} className={inter.variable}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
