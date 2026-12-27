import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'inverse' | 'outline';

const base =
  'inline-flex min-h-12 items-center justify-center rounded-[var(--radius-card)] px-5 text-base font-semibold transition-[color,background-color,box-shadow,transform] duration-200 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60';
const variants: Record<Variant, string> = {
  // White text only ever sits on sky-deep (5.0:1) or deep; sky itself is too light for it.
  primary: 'bg-sky-deep text-white hover:bg-deep',
  secondary: 'border border-control bg-white text-ink hover:bg-sky-pale',
  // On a sky-deep band: sky-deep text on white (5.9:1).
  inverse: 'bg-white text-sky-deep hover:bg-sky-pale',
  outline: 'border-2 border-sky-deep bg-white text-sky-deep hover:bg-sky-pale',
};

export function Button({
  variant = 'primary',
  full = false,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; full?: boolean }) {
  return (
    <button
      type={type}
      className={`${base} ${variants[variant]} ${full ? 'w-full' : ''} ${className}`}
      {...rest}
    />
  );
}

export function ButtonLink({
  href,
  children,
  variant = 'primary',
  full = false,
  className = '',
}: {
  href: string;
  children: ReactNode;
  variant?: Variant;
  full?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={`${base} ${variants[variant]} ${full ? 'w-full' : ''} ${className}`}
    >
      {children}
    </Link>
  );
}
