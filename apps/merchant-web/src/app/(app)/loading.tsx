import { Skeleton } from '@ebalangay/ui-web';

/** Same outline as the store shell, so the page doesn't jump when it arrives. */
export default function Loading() {
  return (
    <div className="flex min-h-dvh bg-surface">
      <div className="hidden w-64 flex-col gap-2 border-r bg-background p-3 md:flex">
        <Skeleton className="mb-4 h-8 w-40" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
      <div className="flex-1">
        <div className="flex h-14 items-center justify-between border-b bg-background px-4">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-8 w-24" />
        </div>
        <div className="p-6">
          <Skeleton className="h-64" />
        </div>
      </div>
    </div>
  );
}
