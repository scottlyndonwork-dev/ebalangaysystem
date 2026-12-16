import { Card } from '@ebalangay/ui-web';
import { type ReactNode, useId } from 'react';

export function SettingsCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <Card className="p-5 sm:p-6">
        <h2 id={id} className="font-semibold">
          {title}
        </h2>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
        {children ? <div className="mt-4">{children}</div> : null}
      </Card>
    </section>
  );
}
