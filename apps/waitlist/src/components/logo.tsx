import Image from 'next/image';
import Link from 'next/link';
import mark from '../../public/brand/logo-mark.png';

/** The eBalangay bag with the wordmark. `large`: the bigger app-style mark on phones only. */
export function Logo({
  href,
  label,
  large = false,
}: {
  href: string;
  label: string;
  large?: boolean;
}) {
  return (
    <Link href={href} aria-label={label} className="flex min-h-12 items-center gap-2">
      <Image
        src={mark}
        alt=""
        priority
        className={`w-auto transition-[height] duration-200 ${large ? 'h-10 max-md:h-12' : 'h-10'}`}
      />
      <span
        className={`font-bold tracking-tight transition-[font-size] duration-200 ${
          large ? 'text-xl max-md:text-[1.7rem] max-md:text-deep' : 'text-xl'
        }`}
      >
        eBalangay
      </span>
    </Link>
  );
}
