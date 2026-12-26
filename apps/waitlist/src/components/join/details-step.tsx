'use client';

import type { WaitlistResources } from '@ebalangay/i18n/waitlist';
import {
  OUTSIDE_BUTUAN,
  WAITLIST_BUSINESS_TYPES,
  type WaitlistBusinessType,
  type WaitlistMe,
} from '@ebalangay/shared';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { errorMessage, isOffline } from '@/lib/messages';
import { Button } from '../button';
import { FieldError } from '../field-error';
import { BarangayPicker } from './barangay-picker';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function TextField({
  label,
  value,
  onChange,
  error,
  note,
  type = 'text',
  autoComplete,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  note?: ReactNode;
  type?: string;
  autoComplete?: string;
  maxLength: number;
}) {
  const id = useId();
  const described = [note ? `${id}-note` : '', error ? `${id}-error` : ''].filter(Boolean);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.95rem] font-semibold">
        {label}
      </label>
      {note && (
        <p id={`${id}-note`} className="-mt-1 mb-1.5 text-[0.95rem] text-ink/75">
          {note}
        </p>
      )}
      <input
        id={id}
        type={type}
        value={value}
        maxLength={maxLength}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={described.join(' ') || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`min-h-12 w-full rounded-[var(--radius-card)] border bg-white px-3 text-lg outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-deep ${
          error ? 'border-2 border-ink' : 'border-control'
        }`}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-start gap-3 py-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-6 shrink-0 accent-sky-deep"
      />
      <span>{children}</span>
    </label>
  );
}

type Errors = Partial<
  Record<'firstName' | 'barangay' | 'city' | 'businessName' | 'businessType' | 'email', string>
>;

/**
 * "Your account is reserved." The account already exists; this only fills it in. With `onCancel`
 * it is "Edit my details" on /me, where news has its own switch.
 */
export function DetailsStep({
  t,
  me,
  onSaved,
  onCancel,
}: {
  t: WaitlistResources;
  me: WaitlistMe;
  onSaved: (me: WaitlistMe) => void;
  onCancel?: () => void;
}) {
  const editing = onCancel !== undefined;
  const d = t.join.details;
  const businessFirst = me.signupRole === 'merchant_owner';
  const hadBusiness = me.signups.some((s) => s.role === 'merchant_owner');
  const [firstName, setFirstName] = useState(me.firstName);
  const [barangay, setBarangay] = useState(
    me.barangayCode ?? (me.outsideCity ? OUTSIDE_BUTUAN : ''),
  );
  const [city, setCity] = useState(me.outsideCity ?? '');
  const [alsoBusiness, setAlsoBusiness] = useState(!businessFirst && hadBusiness);
  const [businessName, setBusinessName] = useState(me.businessName ?? '');
  const [businessType, setBusinessType] = useState<WaitlistBusinessType | ''>(
    me.businessType ?? '',
  );
  const [email, setEmail] = useState(me.email ?? '');
  const [news, setNews] = useState(me.news);
  // A business already on the list keeps its business fields; the role isn't removed here.
  const lockBusiness = editing && hadBusiness;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const typeId = useId();
  const waitingForOnline = useRef(false);
  const business = businessFirst || alsoBusiness;

  function validate(): Errors {
    const e: Errors = {};
    if (!firstName.trim()) e.firstName = d.required;
    if (!barangay) e.barangay = d.required;
    if (barangay === OUTSIDE_BUTUAN && !city.trim()) e.city = d.required;
    if (business && !businessName.trim()) e.businessName = d.required;
    if (business && !businessType) e.businessType = d.required;
    if (email.trim() && !EMAIL.test(email.trim())) e.email = d.emailInvalid;
    return e;
  }

  async function save() {
    const e = validate();
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const outside = barangay === OUTSIDE_BUTUAN;
      onSaved(
        await api.waitlist.saveDetails({
          firstName: firstName.trim(),
          barangayCode: outside ? null : barangay,
          outsideCity: outside ? city.trim() : null,
          alsoBusiness,
          businessName: business ? businessName.trim() : null,
          businessType: business && businessType ? businessType : null,
          email: email.trim() || null,
          news,
        }),
      );
    } catch (err) {
      const message = errorMessage(t, err);
      if (message === d.emailTaken) setErrors({ email: message });
      else setFormError(message);
      // Offline: what was typed stays here and goes out once the phone is back online.
      if (isOffline(err) && !waitingForOnline.current) {
        waitingForOnline.current = true;
        window.addEventListener(
          'online',
          () => {
            waitingForOnline.current = false;
            void save();
          },
          { once: true },
        );
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (Object.keys(errors).length) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);

  const businessFields = (
    <>
      <TextField
        label={d.businessName}
        value={businessName}
        onChange={setBusinessName}
        error={errors.businessName}
        autoComplete="organization"
        maxLength={80}
      />
      <div>
        <label htmlFor={typeId} className="mb-1.5 block text-[0.95rem] font-semibold">
          {d.businessType}
        </label>
        <select
          id={typeId}
          value={businessType}
          aria-invalid={errors.businessType ? true : undefined}
          aria-describedby={errors.businessType ? `${typeId}-error` : undefined}
          onChange={(e) => setBusinessType(e.target.value as WaitlistBusinessType)}
          className={`min-h-12 w-full rounded-[var(--radius-card)] border bg-white px-3 text-lg outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-deep ${
            errors.businessType ? 'border-2 border-ink' : 'border-control'
          }`}
        >
          <option value="" disabled>
            {d.chooseType}
          </option>
          {WAITLIST_BUSINESS_TYPES.map((type) => (
            <option key={type} value={type}>
              {t.join.businessTypes[type]}
            </option>
          ))}
        </select>
        <FieldError id={`${typeId}-error`}>{errors.businessType}</FieldError>
      </div>
    </>
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="flex flex-col gap-5"
    >
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
        {editing ? t.me.edit : businessFirst ? d.businessHeading : d.customerHeading}
      </h1>
      <TextField
        label={d.firstName}
        value={firstName}
        onChange={setFirstName}
        error={errors.firstName}
        autoComplete="given-name"
        maxLength={50}
      />
      {businessFirst && businessFields}
      <BarangayPicker
        value={barangay}
        onChange={setBarangay}
        city={city}
        onCity={setCity}
        labels={{
          legend: d.barangay,
          search: d.barangaySearch,
          none: d.barangayNone,
          outside: d.outsideButuan,
          city: d.city,
        }}
        error={errors.barangay}
        cityError={errors.city}
      />
      {!businessFirst && (
        <>
          {!lockBusiness && (
            <Check checked={alsoBusiness} onChange={setAlsoBusiness}>
              {d.alsoBusiness}
            </Check>
          )}
          {alsoBusiness && businessFields}
        </>
      )}
      <TextField
        label={d.email}
        note={d.emailNote}
        type="email"
        value={email}
        onChange={setEmail}
        error={errors.email}
        autoComplete="email"
        maxLength={254}
      />
      {!editing && (
        <Check checked={news} onChange={setNews}>
          {d.news}
        </Check>
      )}
      <FieldError id="details-error">{formError}</FieldError>
      <Button type="submit" full disabled={busy} aria-busy={busy}>
        {editing ? t.me.save : d.continue}
      </Button>
      {onCancel && (
        <Button variant="secondary" full onClick={onCancel} disabled={busy}>
          {t.me.cancel}
        </Button>
      )}
    </form>
  );
}
