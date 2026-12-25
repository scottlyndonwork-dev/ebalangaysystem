import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import { PhoneFrame } from '../phone-frame';

/*
 * HTML sketches of the app. Grey bars stand in for prices, names and amounts on purpose: a
 * preview must not show figures or stores that don't exist.
 */

const Bar = ({ w, strong = false }: { w: string; strong?: boolean }) => (
  <span
    className={`block h-2 rounded-full ${strong ? 'bg-ink/25' : 'bg-ink/10'}`}
    style={{ width: w }}
  />
);

export function CustomerPreview({ t }: { t: WaitlistResources }) {
  const stores = [
    t.join.businessTypes.sari_sari,
    t.join.businessTypes.restaurant,
    t.join.businessTypes.pharmacy,
    t.join.businessTypes.grocery,
  ];
  return (
    <PhoneFrame label={t.preview.label} title={t.hero.customer.preview}>
      <p className="text-[0.8rem] font-bold">{t.preview.customer.title}</p>
      <div className="mt-2 flex h-7 items-center gap-2 rounded-lg border border-line px-2">
        <span className="size-3 rounded-full border-2 border-ink/30" />
        <Bar w="45%" />
      </div>
      <ul className="mt-3 flex flex-col gap-2">
        {stores.map((name, i) => (
          <li key={name} className="flex items-center gap-2.5 rounded-lg border border-line p-2">
            <span className={`size-9 shrink-0 rounded-md ${i % 2 ? 'bg-sky' : 'bg-sky-pale'}`} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-[0.72rem] leading-tight font-semibold">{name}</span>
              <Bar w={`${60 - i * 8}%`} />
            </span>
            <span className="rounded-full bg-sky-pale px-2 py-0.5 text-[0.62rem] font-semibold text-sky-deep">
              {t.preview.customer.open}
            </span>
          </li>
        ))}
      </ul>
    </PhoneFrame>
  );
}

const BARS = [38, 52, 44, 70, 58, 84, 64];

export function BusinessPreview({ t }: { t: WaitlistResources }) {
  return (
    <PhoneFrame label={t.preview.label} title={t.hero.business.preview}>
      <p className="text-[0.8rem] font-bold">{t.preview.business.title}</p>
      <div className="mt-2 rounded-lg border border-line p-2.5">
        <Bar w="40%" strong />
        <div className="mt-3 flex h-16 items-end gap-1.5">
          {BARS.map((h, i) => (
            <span
              key={i}
              className={`flex-1 rounded-t ${i === BARS.length - 1 ? 'bg-sky-deep' : 'bg-sky'}`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </div>
      <div className="mt-2 rounded-lg border border-line p-2.5">
        <p className="text-[0.7rem] font-semibold">{t.preview.business.low}</p>
        <div className="mt-2 flex flex-col gap-1.5">
          <Bar w="70%" />
          <Bar w="55%" />
        </div>
      </div>
      <div className="mt-2 rounded-lg bg-sky-pale p-2.5">
        <p className="text-[0.7rem] font-semibold">{t.building.business.opening.utang}</p>
        <div className="mt-2 flex flex-col gap-1.5">
          <Bar w="62%" />
          <Bar w="48%" />
        </div>
      </div>
    </PhoneFrame>
  );
}
