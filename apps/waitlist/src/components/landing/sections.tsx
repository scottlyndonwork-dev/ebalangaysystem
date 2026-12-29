import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { siteConfig } from '../../../site.config';
import { Boat } from '../boat';
import { Button } from '../button';
import { PhotoSlot } from '../photo-slot';

type Copy = { t: WaitlistResources; business: boolean };

function Section({
  id,
  title,
  tint = false,
  children,
}: {
  id: string;
  title: string;
  tint?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={tint ? 'bg-sky-pale' : undefined}>
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 md:py-16">
        <h2
          id={id}
          className="max-w-2xl text-[1.75rem] leading-tight font-bold tracking-tight md:text-4xl"
        >
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

const Tick = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="mt-1 size-5 shrink-0">
    <circle cx="10" cy="10" r="10" fill="var(--color-sky)" />
    <path d="M6 10.5l2.6 2.6L14 7.6" fill="none" stroke="var(--color-ink)" strokeWidth="2" />
  </svg>
);
const Later = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="mt-1 size-5 shrink-0">
    <circle
      cx="10"
      cy="10"
      r="9"
      fill="none"
      stroke="var(--color-ink)"
      strokeWidth="1.5"
      strokeOpacity="0.5"
    />
    <path d="M10 5.5V10l3 2" fill="none" stroke="var(--color-ink)" strokeWidth="1.5" />
  </svg>
);

function TickList({ items, icon = 'tick' }: { items: string[]; icon?: 'tick' | 'later' }) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3">
          {icon === 'tick' ? <Tick /> : <Later />}
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function ProblemSection({ t, business }: Copy) {
  const p = business ? t.problem.business : t.problem.customer;
  return (
    <Section id="problem" title={p.title} tint>
      <ul className="mt-8 grid gap-4 md:grid-cols-3">
        {Object.values(p.items).map((item) => (
          <li
            key={item.title}
            className="rounded-[var(--radius-card)] border border-line bg-white p-5"
          >
            <p className="text-lg font-bold">{item.title}</p>
            <p className="mt-1">{item.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function HowSection({ t, business }: Copy) {
  const h = t.how;
  const steps = business
    ? [
        h.business.s1,
        h.business.s2,
        siteConfig.supplierOrderingTag === 'later' ? h.business.s3Later : h.business.s3,
      ]
    : [h.customer.s1, h.customer.s2, h.customer.s3];
  const icons = business ? [StoreIcon, BagIcon, BoxIcon] : [StoreIcon, BagIcon, ScooterIcon];
  return (
    <Section id="how" title={h.title}>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {steps.map((s, i) => {
          const Icon = icons[i] ?? StoreIcon;
          return (
            <li key={s.title} className="flex gap-4 md:flex-col">
              <span
                aria-hidden
                className="relative flex size-16 shrink-0 items-center justify-center rounded-full bg-sky-pale text-sky-deep"
              >
                <Icon />
                <span className="absolute -top-1 -right-1 flex size-7 items-center justify-center rounded-full bg-sky text-sm font-bold text-ink">
                  {i + 1}
                </span>
              </span>
              <div>
                <p className="sr-only">{fill(h.step, { n: i + 1 })}</p>
                <p className="text-lg font-bold">{s.title}</p>
                <p className="mt-1">{s.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

export function BuildingSection({ t, business }: Copy) {
  const b = t.building;
  const later = siteConfig.supplierOrderingTag === 'later';
  const opening = business ? Object.values(b.business.opening) : Object.values(b.customer.opening);
  const comingLater = business ? Object.values(b.business.later) : Object.values(b.customer.later);
  if (business) (later ? comingLater : opening).push(b.business.suppliers);
  return (
    <Section id="building" title={b.title} tint>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="rounded-[var(--radius-card)] border border-line bg-white p-5">
          <h3 className="mb-4 text-lg font-bold">{b.atOpening}</h3>
          <TickList items={opening} />
        </div>
        <div className="rounded-[var(--radius-card)] border border-line bg-white p-5">
          <h3 className="mb-4 text-lg font-bold">{b.comingLater}</h3>
          <TickList items={comingLater} icon="later" />
        </div>
      </div>
      <p className="mt-6 font-semibold">{b.closing}</p>
    </Section>
  );
}

export function BenefitsSection({ t, business }: Copy) {
  const { foundingOfferEnabled, foundingOfferLimit, promoPermitNumber, openByBarangay } =
    siteConfig;
  const c = t.benefits.customer;
  const m = t.benefits.business;
  const items = business
    ? foundingOfferEnabled
      ? [m.offer, m.setup, m.listed, fill(m.limit, { limit: foundingOfferLimit })]
      : [m.fallback, m.setup, m.listed]
    : [c.ready, c.early, c.badge, ...(openByBarangay ? [c.count] : [])];
  return (
    <Section id="benefits" title={business ? m.title : c.title}>
      <div className="mt-8 max-w-2xl">
        <TickList items={items} />
        {business && foundingOfferEnabled && promoPermitNumber && (
          <p className="mt-6 text-sm text-ink/75">
            {fill(t.benefits.permit, { permit: promoPermitNumber })}
          </p>
        )}
      </div>
    </Section>
  );
}

export function StorySection({ t }: { t: WaitlistResources }) {
  const { team } = siteConfig;
  return (
    <Section id="story" title={t.story.title} tint>
      <div className="mt-6 grid items-center gap-8 md:grid-cols-2">
        <div>
          <p className="max-w-xl">{t.story.body}</p>
          {team.length > 0 && (
            <ul className="mt-4 flex flex-col gap-4">
              {team.map((m) => (
                <li key={m.name} className="flex items-center gap-3">
                  {m.photo && (
                    <Image
                      src={m.photo}
                      alt=""
                      width={56}
                      height={56}
                      className="size-14 rounded-full object-cover"
                    />
                  )}
                  <span>
                    <span className="block font-semibold">{m.name}</span>
                    <span className="block">{m.line}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <FloatingBoat />
          <PhotoSlot slot="story" className="mt-6" />
        </div>
      </div>
    </Section>
  );
}

export function FaqSection({ t, business = false }: { t: WaitlistResources; business?: boolean }) {
  const f = t.faq;
  const items = [
    f.now,
    {
      q: f.when.q,
      a: siteConfig.openingDate
        ? fill(f.when.a, { date: siteConfig.openingDate })
        : f.when.fallback,
    },
    f.free,
    // Business-only questions stay on the business page.
    ...(business ? [f.documents, f.grab] : []),
    f.number,
    f.questions,
    f.both,
    f.delete,
  ];
  return (
    <Section id="faq" title={f.title}>
      <div className="mt-8 max-w-3xl divide-y divide-ink/15 border-y border-line">
        {items.map((item) => (
          <details key={item.q} className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-semibold [&::-webkit-details-marker]:hidden">
              {item.q}
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                className="size-5 shrink-0 transition-transform group-open:rotate-180"
              >
                <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
            </summary>
            <p className="pb-5">{item.a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

export function FinalSection({ t, business, onReserve }: Copy & { onReserve: () => void }) {
  const f = business ? t.final.business : t.final.customer;
  return (
    <section aria-labelledby="final" className="bg-sky-deep text-white">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-14 sm:px-6 md:items-center md:text-center">
        <h2
          id="final"
          className="text-[1.75rem] leading-tight font-bold tracking-tight md:text-4xl"
        >
          {f.title}
        </h2>
        <Button
          variant="inverse"
          onClick={onReserve}
          className="w-full focus-visible:outline-white sm:w-auto"
        >
          {f.button}
        </Button>
      </div>
    </section>
  );
}

/* Step icons: simple line drawings in sky-deep, decoration next to the step's own text. */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}
const StoreIcon = () => (
  <Icon>
    <path d="M4 10v10h16V10" />
    <path d="M3 10l1.6-5.5h14.8L21 10z" />
    <path d="M10 20v-5h4v5" />
  </Icon>
);
const BagIcon = () => (
  <Icon>
    <path d="M5 8h14l-1.2 12H6.2z" />
    <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
  </Icon>
);
const ScooterIcon = () => (
  <Icon>
    <circle cx="6" cy="17.5" r="2.3" />
    <circle cx="18.5" cy="17.5" r="2.3" />
    <path d="M3.5 7.5h6v5h-6z" />
    <path d="M3 14.5h9.5l2 3h1.7" />
    <path d="M18.5 17.5 15.5 6h-2" />
  </Icon>
);
const BoxIcon = () => (
  <Icon>
    <path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z" />
    <path d="M3.5 7.5 12 11.5l8.5-4" />
    <path d="M12 11.5v9" />
  </Icon>
);

/** One wave strip, two periods wide, so sliding it by half loops without a seam. */
const WAVE = 'M0 10Q25 2 50 10T100 10T150 10T200 10T250 10T300 10T350 10T400 10V24H0Z';

/** The finished boat riding on the river: it bobs, and the front wave covers the hull. */
function FloatingBoat() {
  return (
    <div className="relative mx-auto max-w-sm overflow-hidden px-4 pt-6 pb-1">
      {/* Back wave, behind the boat */}
      <svg
        aria-hidden
        viewBox="0 0 400 24"
        preserveAspectRatio="none"
        className="wave-drift-slow absolute bottom-0 left-0 h-20 w-[200%] text-sky/25"
      >
        <path d={WAVE} fill="currentColor" />
      </svg>
      <div className="bob relative">
        <Boat placed={10} className="mx-auto max-w-sm" />
      </div>
      {/* Front waves, over the bottom of the hull */}
      <svg
        aria-hidden
        viewBox="0 0 400 24"
        preserveAspectRatio="none"
        className="wave-drift absolute bottom-0 left-0 h-14 w-[200%] text-sky/60"
      >
        <path d={WAVE} fill="currentColor" />
      </svg>
      <svg
        aria-hidden
        viewBox="0 0 400 24"
        preserveAspectRatio="none"
        className="wave-drift-back absolute -bottom-2 left-0 h-10 w-[200%] text-sky-deep/45"
      >
        <path d={WAVE} fill="currentColor" />
      </svg>
    </div>
  );
}
