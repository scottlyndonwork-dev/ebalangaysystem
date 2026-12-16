import { Store } from 'lucide-react';

export function Brand({ name, compact }: { name: string; compact?: boolean }) {
  return (
    <span className="flex items-center gap-2 font-semibold">
      <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Store aria-hidden className="size-4" />
      </span>
      <span className={compact ? 'sr-only' : 'truncate'}>{name}</span>
    </span>
  );
}
