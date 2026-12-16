import { Card } from '@ebalangay/ui-web';
import type { ReactNode } from 'react';

/** Centered message in place of page content. */
export function Notice({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      {body ? <p className="max-w-sm text-sm text-muted-foreground">{body}</p> : null}
      {children}
    </Card>
  );
}
