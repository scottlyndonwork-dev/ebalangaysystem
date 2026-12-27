import { fill, type WaitlistResources } from '@ebalangay/i18n/waitlist';
import Image from 'next/image';
import type { ReactNode } from 'react';
import mark from '../../../public/brand/logo-mark.png';
import {
  BagIcon,
  BasketIcon,
  BellIcon,
  BoxIcon,
  ChevronIcon,
  CupIcon,
  DotsIcon,
  HeartIcon,
  HomeIcon,
  PillIcon,
  PinIcon,
  PlusIcon,
  ReceiptIcon,
  SearchIcon,
  StoreIcon,
  UserIcon,
} from './icons';

/*
 * The marketplace home screen, built in HTML so it stays sharp and light. Store names are
 * store types and the prices are sample prices: it is captioned "Design preview" and never
 * names a real store, rating or count.
 */
/** Phone frame, status bar and bottom tabs shared by both previews. */
function PhoneShell({
  label,
  title,
  tabs,
  children,
}: {
  label: string;
  title: string;
  tabs: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="mx-auto w-full max-w-[18.5rem]">
      <div className="float [perspective:1400px]">
        <div
          role="img"
          aria-label={`${label}: ${title}`}
          className="relative rounded-[2.75rem] bg-ink p-[9px] shadow-phone lg:[transform:rotateY(-10deg)_rotateX(4deg)]"
        >
          <div
            aria-hidden
            className="relative overflow-hidden rounded-[2.2rem] bg-white text-ink select-none"
          >
            <div className="flex h-7 items-center justify-between px-6 text-[0.6rem] font-semibold">
              <span>9:41</span>
              <span className="absolute left-1/2 top-1.5 h-[1.1rem] w-20 -translate-x-1/2 rounded-full bg-ink" />
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-3 rounded-sm bg-ink" />
                <span className="h-2 w-4 rounded-[3px] border border-ink" />
              </span>
            </div>
            <div className="px-3.5 pb-2">{children}</div>
            <ul className="mt-1 grid grid-cols-4 border-t border-line px-2 pt-1.5 pb-3 text-center text-[0.5rem] font-medium text-muted">
              {tabs}
            </ul>
          </div>
        </div>
      </div>
      <figcaption className="mx-auto mt-4 w-fit rounded-full bg-white/90 px-3 py-0.5 text-center text-sm font-semibold text-muted">
        {label}
      </figcaption>
    </figure>
  );
}

const AppBar = ({ children }: { children?: ReactNode }) => (
  <div className="flex items-center justify-between py-1.5">
    <span className="flex items-center gap-1.5">
      <Image src={mark} alt="" className="h-6 w-auto" />
      <span className="text-[0.85rem] font-bold tracking-tight text-deep">eBalangay</span>
    </span>
    {children}
  </div>
);

export function AppPreview({ t, label }: { t: WaitlistResources; label: string }) {
  const a = t.landing.app;
  return (
    <PhoneShell
      label={label}
      title={a.title}
      tabs={
        <>
          <Tab icon={<HomeIcon className="size-4" />} label={a.nav.home} active />
          <Tab icon={<ReceiptIcon className="size-4" />} label={a.nav.orders} />
          <Tab icon={<HeartIcon className="size-4" />} label={a.nav.favorites} />
          <Tab icon={<UserIcon className="size-4" />} label={a.nav.account} />
        </>
      }
    >
      <AppBar>
        <span className="flex items-center gap-2 text-ink">
          <BellIcon className="size-[1.05rem]" />
          <span className="relative">
            <BagIcon className="size-[1.1rem]" />
            <span className="absolute -top-1 -right-1 size-2 rounded-full bg-sky" />
          </span>
        </span>
      </AppBar>
      <p className="flex items-center gap-1 text-[0.62rem] font-semibold">
        <PinIcon className="size-3 text-sky" strokeWidth={2.2} />
        {a.city}
        <ChevronIcon className="size-3" strokeWidth={2.2} />
      </p>

      <div className="mt-2 flex h-8 items-center gap-1.5 rounded-xl border border-line bg-mist px-2.5 text-[0.6rem] text-muted">
        <SearchIcon className="size-3.5" />
        {a.search}
      </div>

      {/* Categories */}
      <ul className="mt-3 grid grid-cols-4 gap-1 text-center text-[0.55rem] leading-tight font-medium">
        <Category icon={<BasketIcon className="size-4" />} label={a.categories.groceries} />
        <Category icon={<CupIcon className="size-4" />} label={a.categories.food} />
        <Category icon={<PillIcon className="size-4" />} label={a.categories.pharmacy} />
        <Category icon={<DotsIcon className="size-4" />} label={a.categories.more} />
      </ul>

      <Heading title={a.featured} more={a.seeAll} />
      <ul className="grid grid-cols-2 gap-2">
        <StoreCard name={a.stores.a} open={a.open} art={<SariSariArt />} />
        <StoreCard name={a.stores.b} open={a.open} art={<CarinderiaArt />} />
      </ul>

      <Heading title={a.popular} more={a.seeAll} />
      <ul className="grid grid-cols-3 gap-1.5">
        <Product name={a.products.veggies} price={a.prices.veggies} art={<VeggiesArt />} />
        <Product name={a.products.water} price={a.prices.water} art={<WaterArt />} />
        <Product name={a.products.chips} price={a.prices.chips} art={<ChipsArt />} />
      </ul>
    </PhoneShell>
  );
}

/** The seller side for the business page: sales, new orders and stock running low. */
export function SellerPreview({ t, label }: { t: WaitlistResources; label: string }) {
  const a = t.landing.appBusiness;
  return (
    <PhoneShell
      label={label}
      title={a.title}
      tabs={
        <>
          <Tab icon={<HomeIcon className="size-4" />} label={a.nav.home} active />
          <Tab icon={<ReceiptIcon className="size-4" />} label={a.nav.orders} />
          <Tab icon={<BoxIcon className="size-4" />} label={a.nav.products} />
          <Tab icon={<UserIcon className="size-4" />} label={a.nav.account} />
        </>
      }
    >
      <AppBar>
        <span className="rounded-full bg-sky-pale px-2 py-0.5 text-[0.55rem] font-bold text-deep">
          {a.seller}
        </span>
      </AppBar>
      <p className="flex items-center gap-1 text-[0.62rem] font-semibold">
        <StoreIcon className="size-3.5 text-sky" strokeWidth={2.2} />
        {a.store}
      </p>

      <div className="mt-2 rounded-xl bg-sky-pale p-2.5">
        <p className="text-[0.55rem] font-semibold text-muted">{a.sales}</p>
        <p className="text-[1.15rem] leading-tight font-extrabold">{a.salesAmount}</p>
        <div className="mt-1.5 flex h-9 items-end gap-1">
          {[40, 62, 48, 75, 58, 88, 70].map((h, i) => (
            <span
              key={i}
              className={`flex-1 rounded-t ${i === 5 ? 'bg-sky-deep' : 'bg-sky'}`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </div>

      <Heading title={a.orders} more={a.seeAll} />
      <ul className="flex flex-col gap-1.5">
        <OrderRow text={a.orderA} amount={a.amountA} accept={a.accept} />
        <OrderRow text={a.orderB} amount={a.amountB} accept={a.accept} />
      </ul>

      <Heading title={a.low} more={a.seeAll} />
      <ul className="grid grid-cols-2 gap-1.5">
        <LowRow name={a.lowA} left={fill(a.left, { n: 2 })} />
        <LowRow name={a.lowB} left={fill(a.left, { n: 3 })} />
      </ul>
    </PhoneShell>
  );
}

const OrderRow = ({ text, amount, accept }: { text: string; amount: string; accept: string }) => (
  <li className="flex items-center gap-2 rounded-lg border border-line p-1.5">
    <span className="flex size-7 items-center justify-center rounded-md bg-sky-pale text-sky">
      <BagIcon className="size-4" />
    </span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[0.55rem] font-semibold">{text}</span>
      <span className="block text-[0.6rem] font-bold">{amount}</span>
    </span>
    <span className="rounded-full bg-sky px-2 py-0.5 text-[0.5rem] font-bold text-ink">
      {accept}
    </span>
  </li>
);

const LowRow = ({ name, left }: { name: string; left: string }) => (
  <li className="rounded-lg border border-line p-1.5">
    <span className="block truncate text-[0.55rem] font-semibold">{name}</span>
    <span className="mt-1 block h-1 rounded-full bg-mist">
      <span className="block h-full w-1/4 rounded-full bg-accent" />
    </span>
    <span className="mt-0.5 block text-[0.5rem] text-muted">{left}</span>
  </li>
);

const Category = ({ icon, label }: { icon: ReactNode; label: string }) => (
  <li className="flex flex-col items-center gap-1">
    <span className="flex size-9 items-center justify-center rounded-full bg-sky-pale text-sky">
      {icon}
    </span>
    {label}
  </li>
);

const Heading = ({ title, more }: { title: string; more: string }) => (
  <p className="mt-3 mb-1.5 flex items-baseline justify-between text-[0.68rem] font-bold">
    {title}
    <span className="text-[0.55rem] font-semibold text-sky-deep">{more} ›</span>
  </p>
);

const StoreCard = ({ name, open, art }: { name: string; open: string; art: ReactNode }) => (
  <li className="overflow-hidden rounded-lg border border-line">
    <div className="h-12 bg-sky-pale">{art}</div>
    <div className="flex items-center justify-between gap-1 px-1.5 py-1">
      <span className="truncate text-[0.55rem] font-semibold">{name}</span>
      <span className="rounded-full bg-sky-pale px-1.5 text-[0.45rem] font-semibold text-sky-deep">
        {open}
      </span>
    </div>
  </li>
);

const Product = ({ name, price, art }: { name: string; price: string; art: ReactNode }) => (
  <li className="relative rounded-lg border border-line p-1">
    <div className="h-11 rounded-md bg-mist">{art}</div>
    <p className="mt-1 text-[0.62rem] font-bold">{price}</p>
    <p className="truncate text-[0.5rem] text-muted">{name}</p>
    <span className="absolute right-1 bottom-1 flex size-4 items-center justify-center rounded-full bg-sky text-white">
      <PlusIcon className="size-3" strokeWidth={2.6} />
    </span>
  </li>
);

const Tab = ({
  icon,
  label,
  active = false,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
}) => (
  <li className={`flex flex-col items-center gap-0.5 ${active ? 'text-sky' : ''}`}>
    {icon}
    {label}
  </li>
);

/* Small flat drawings for the preview. Colors are picture colors, not UI tokens. */
const art = 'h-full w-full';
const SariSariArt = () => (
  <svg viewBox="0 0 120 48" className={art} preserveAspectRatio="xMidYMax slice">
    <rect x="22" y="16" width="76" height="32" fill="#FFFFFF" />
    <path d="M18 16h84l-6-10H24z" fill="#0876A9" />
    <path
      d="M30 6l-4 10M42 6l-2 10M54 6v10M66 6v10M78 6l2 10M90 6l4 10"
      stroke="#FFFFFF"
      strokeWidth="3"
    />
    <rect
      x="30"
      y="22"
      width="36"
      height="18"
      rx="2"
      fill="#E6F5FC"
      stroke="#0876A9"
      strokeWidth="1.2"
    />
    <path d="M34 30h28M34 35h28" stroke="#05B2FF" strokeWidth="2.5" />
    <rect x="72" y="24" width="18" height="24" fill="#FBBF24" />
  </svg>
);
const CarinderiaArt = () => (
  <svg viewBox="0 0 120 48" className={art} preserveAspectRatio="xMidYMax slice">
    <rect x="20" y="18" width="80" height="30" fill="#FFFFFF" />
    <path d="M14 18h92l-10-12H24z" fill="#FBBF24" />
    <rect x="28" y="28" width="64" height="8" rx="2" fill="#0876A9" />
    <circle cx="40" cy="26" r="5" fill="#F97316" />
    <circle cx="60" cy="26" r="5" fill="#16A34A" />
    <circle cx="80" cy="26" r="5" fill="#B45309" />
  </svg>
);
const VeggiesArt = () => (
  <svg viewBox="0 0 60 44" className={art}>
    <ellipse cx="30" cy="36" rx="22" ry="5" fill="#E6F5FC" />
    <circle cx="22" cy="27" r="9" fill="#DC2626" />
    <path d="M20 18c2-3 5-3 6 0" stroke="#15803D" strokeWidth="2" fill="none" />
    <path d="M30 34c0-12 4-20 14-24-2 10-6 18-14 24z" fill="#16A34A" />
    <path d="M36 32c4-8 10-12 16-12-3 7-9 11-16 12z" fill="#22C55E" />
    <rect x="12" y="30" width="10" height="6" rx="3" fill="#F59E0B" />
  </svg>
);
const WaterArt = () => (
  <svg viewBox="0 0 60 44" className={art}>
    <rect x="25" y="4" width="10" height="5" rx="1" fill="#0876A9" />
    <path d="M23 12c0-2 2-3 3-3h8c1 0 3 1 3 3v26a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3z" fill="#BAE6FD" />
    <rect x="23" y="20" width="14" height="9" fill="#05B2FF" />
  </svg>
);
const ChipsArt = () => (
  <svg viewBox="0 0 60 44" className={art}>
    <path d="M18 6h24l-2 4 2 4v18l-2 4 2 4H18l2-4-2-4V14l2-4z" fill="#F59E0B" />
    <rect x="22" y="16" width="16" height="12" rx="2" fill="#DC2626" />
    <circle cx="30" cy="22" r="3" fill="#FDE68A" />
  </svg>
);
