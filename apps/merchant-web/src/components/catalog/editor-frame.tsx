import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { catalogPath } from '@/lib/catalog';
import { getT } from '@/lib/locale';

export async function EditorFrame({
  storeId,
  title,
  children,
}: {
  storeId: string;
  title: string;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href={catalogPath(storeId, 'products')}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft aria-hidden className="size-4" /> {t('merchant:catalog.editor.back')}
        </Link>
        <h1 className="mt-1 break-words text-xl font-semibold">{title}</h1>
      </div>
      {children}
    </div>
  );
}
