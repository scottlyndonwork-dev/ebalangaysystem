import Image from 'next/image';
import Link from 'next/link';
import mark from '../../public/brand/logo-mark.png';

/** The eBalangay bag with the wordmark. */
export function Logo({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={label} className="flex min-h-12 items-center gap-2">
      <Image src={mark} alt="" priority className="h-10 w-auto" />
      <span className="text-xl font-bold tracking-tight">eBalangay</span>
    </Link>
  );
}
