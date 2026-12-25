import type { ReactNode } from 'react';

/** A plain phone outline for HTML previews of the app, always labelled as a design preview. */
export function PhoneFrame({
  label,
  title,
  children,
}: {
  label: string;
  /** What the preview shows, for screen readers. */
  title: string;
  children: ReactNode;
}) {
  return (
    <figure className="mx-auto w-full max-w-[17rem] md:max-w-[21rem]">
      <div
        role="img"
        aria-label={`${label}: ${title}`}
        className="overflow-hidden rounded-[28px] border-[6px] border-ink bg-white"
      >
        <div aria-hidden className="mx-auto mt-2 h-1.5 w-14 rounded-full bg-ink/20" />
        <div aria-hidden className="p-3">
          {children}
        </div>
      </div>
      <figcaption className="mt-2 text-center text-sm font-semibold text-ink/70">
        {label}
      </figcaption>
    </figure>
  );
}
