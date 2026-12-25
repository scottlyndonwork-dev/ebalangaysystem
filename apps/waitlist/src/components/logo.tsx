import Link from 'next/link';

/** Wordmark with a small balangay. */
export function Logo({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={label} className="flex min-h-12 items-center gap-2">
      <svg aria-hidden viewBox="0 0 40 24" className="h-6 w-10">
        <path d="M2 9 Q20 20 38 9 L35 16 Q20 25 5 16 Z" fill="var(--color-sky)" />
        <path d="M2 9 Q20 20 38 9" fill="none" stroke="var(--color-ink)" strokeWidth="1.5" />
        <path
          d="M2 9 L1 4 M38 9 L39 4"
          stroke="var(--color-ink)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className="text-xl font-bold tracking-tight">eBalangay</span>
    </Link>
  );
}
