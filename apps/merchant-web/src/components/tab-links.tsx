import { cn } from '@ebalangay/ui-web';
import Link from 'next/link';

/** Tabs that are pages of their own. */
export function TabLinks({
  label,
  tabs,
}: {
  label: string;
  tabs: readonly { href: string; label: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex gap-1 overflow-x-auto rounded-md bg-muted p-1">
        {tabs.map((tab) => (
          <li key={tab.href} className="flex-1">
            <Link
              href={tab.href}
              aria-current={tab.current ? 'page' : undefined}
              className={cn(
                'flex h-9 items-center justify-center whitespace-nowrap rounded-sm px-3 text-sm font-medium',
                tab.current ? 'bg-background shadow-sm' : 'text-muted-foreground',
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
