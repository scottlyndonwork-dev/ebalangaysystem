'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  type AdCampaign,
  type AdOptions,
  formatCentavos,
  MAX_AD_BARANGAYS,
  MAX_AD_DAYS,
  MAX_AD_ZONES,
  MAX_IMAGE_BYTES,
} from '@ebalangay/shared';
import { Button, Card, cn, Input, matchesAccept, MoneyInput } from '@ebalangay/ui-web';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Upload } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { FormError } from '@/components/code-form';
import {
  AD_PHOTO_ACCEPT,
  AD_PLACEMENTS,
  adChanges,
  adForm,
  type AdForm,
  type AdProblem,
  newAdForm,
  startLocked,
  tapsLeft,
  toAdInput,
} from '@/lib/ads';
import { adPath, promotionsPath } from '@/lib/promotions';
import { useErrorText } from '@/lib/use-error-text';
import { AdAreas } from './ad-areas';
import { Field, ScheduleFields } from './fields';

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4 p-4">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </Card>
  );
}

/** Creates a draft ad, or changes one that is not over. Saving opens the ad's page. */
export function AdEditor({
  storeId,
  options,
  ad,
}: {
  storeId: string;
  options: AdOptions;
  ad?: AdCampaign;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const qc = useQueryClient();
  const router = useRouter();
  const errorText = useErrorText();
  const k = 'promotions.ads.form';
  const [form, setForm] = useState<AdForm>(() => (ad ? adForm(ad) : newAdForm(options)));
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<AdForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setProblem(null);
  };
  const launched = Boolean(ad && ad.status !== 'draft');
  const lockedStart = ad ? startLocked(ad) : false;

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  async function pick(picked: File | undefined) {
    if (!picked) return;
    setProblem(null);
    if (!matchesAccept(picked, AD_PHOTO_ACCEPT)) {
      setProblem(t(`${k}.errors.type`));
    } else if (picked.size > MAX_IMAGE_BYTES) {
      setProblem(t(`${k}.errors.tooLarge`, { size: megabytes(MAX_IMAGE_BYTES) }));
    } else {
      setUploading(true);
      try {
        const { fileKey } = await api.adCampaigns.uploadCreative(storeId, picked);
        setPreview(URL.createObjectURL(picked));
        set({ creativeFileKey: fileKey });
      } catch {
        setProblem(t(`${k}.errors.failed`));
      } finally {
        setUploading(false);
      }
    }
    if (file.current) file.current.value = '';
  }

  const problemText = (p: AdProblem) =>
    t(`${k}.errors.${p}`, {
      min: formatCentavos(p === 'minBid' ? options.minBidCentavos : options.minBudgetCentavos),
      max: p === 'zones' ? MAX_AD_ZONES : MAX_AD_BARANGAYS,
      days: MAX_AD_DAYS,
    });

  const save = useMutation({
    mutationFn: async (): Promise<AdCampaign> => {
      const out = toAdInput(form, options);
      if ('problem' in out) {
        setProblem(problemText(out.problem));
        throw new Error('invalid');
      }
      if (!ad) return api.adCampaigns.create(storeId, out.input);
      const changes = adChanges(ad, out.input);
      return Object.keys(changes).length ? api.adCampaigns.update(storeId, ad.id, changes) : ad;
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: queryKeys.merchants.adCampaigns(storeId) });
      router.push(`${adPath(storeId, saved.id)}?saved=${ad ? 'updated' : 'created'}`);
    },
  });
  const error =
    problem ?? (save.error && save.error.message !== 'invalid' ? errorText(save.error) : null);
  const picture =
    form.creativeFileKey === undefined ? form.creativeUrl : form.creativeFileKey && preview;
  const estimate = tapsLeft(form.budget, ad?.stats.spentCentavos ?? 0, form.bid);
  const back = ad ? adPath(storeId, ad.id) : promotionsPath(storeId, 'ads');

  return (
    <form
      className="flex max-w-3xl flex-col gap-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Link
        href={back}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {t(ad ? `${k}.cancel` : 'promotions.ads.back')}
      </Link>
      <h2 className="text-lg font-semibold">
        {ad ? t(`${k}.titleEdit`, { name: ad.name }) : t(`${k}.titleNew`)}
      </h2>

      <Section title={t('promotions.ads.name')}>
        <Field id="ad-name" label={t(`${k}.name`)} hint={t(`${k}.nameHint`)}>
          <Input
            id="ad-name"
            value={form.name}
            maxLength={80}
            aria-describedby="ad-name-hint"
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field id="ad-headline" label={t(`${k}.headline`)} hint={t(`${k}.headlineHint`)}>
          <Input
            id="ad-headline"
            value={form.headline}
            maxLength={90}
            aria-describedby="ad-headline-hint"
            onChange={(e) => set({ headline: e.target.value })}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ad-picture" className="text-sm font-medium">
            {t(`${k}.picture`)}
          </label>
          <p id="ad-picture-hint" className="text-xs text-muted-foreground">
            {t(`${k}.pictureHint`, { size: megabytes(MAX_IMAGE_BYTES) })}
          </p>
          <input
            ref={file}
            id="ad-picture"
            type="file"
            accept={AD_PHOTO_ACCEPT}
            className="sr-only"
            aria-describedby="ad-picture-hint"
            onChange={(e) => void pick(e.target.files?.[0])}
          />
          <div className="flex flex-wrap items-center gap-3">
            {picture ? (
              <img
                src={picture}
                alt={t(`${k}.pictureAlt`)}
                className="h-28 w-48 rounded-md border object-cover"
              />
            ) : null}
            <Button variant="outline" disabled={uploading} onClick={() => file.current?.click()}>
              <Upload />
              {uploading ? t(`${k}.uploading`) : t(picture ? `${k}.change` : `${k}.choose`)}
            </Button>
            {picture ? (
              <Button
                variant="ghost"
                disabled={uploading}
                onClick={() => {
                  setPreview(null);
                  set({ creativeFileKey: ad?.creativeUrl ? null : undefined, creativeUrl: null });
                }}
              >
                {t(`${k}.useCover`)}
              </Button>
            ) : null}
          </div>
        </div>
      </Section>

      <Section title={t(`${k}.placement`)}>
        <fieldset className="flex flex-col gap-2" disabled={launched}>
          <legend className="sr-only">{t(`${k}.placement`)}</legend>
          {launched ? (
            <p className="text-xs text-muted-foreground">{t(`${k}.placementLocked`)}</p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {AD_PLACEMENTS.map((p) => (
              <label
                key={p}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-lg border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70',
                )}
              >
                <input
                  type="radio"
                  name="ad-placement"
                  value={p}
                  checked={form.placement === p}
                  onChange={() => set({ placement: p })}
                  className="mt-1 accent-[var(--primary)]"
                />
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{t(`promotions.ads.placement.${p}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(`promotions.ads.placementHint.${p}`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title={t('promotions.ads.detail.budget')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="ad-budget"
            label={t(`${k}.budget`)}
            hint={t(`${k}.budgetHint`, { min: formatCentavos(options.minBudgetCentavos) })}
          >
            <MoneyInput
              id="ad-budget"
              value={form.budget}
              aria-describedby="ad-budget-hint"
              onChange={(budget) => set({ budget })}
            />
          </Field>
          <Field
            id="ad-bid"
            label={t(`${k}.bid`)}
            hint={t(`${k}.bidHint`, { min: formatCentavos(options.minBidCentavos) })}
          >
            <MoneyInput
              id="ad-bid"
              value={form.bid}
              aria-describedby="ad-bid-hint"
              onChange={(bid) => set({ bid })}
            />
          </Field>
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {estimate > 0 ? t(`${k}.estimate`, { count: estimate }) : null}
        </p>
      </Section>

      <Section title={t(`${k}.areas`)}>
        <AdAreas
          options={options}
          zoneIds={form.zoneIds}
          barangays={form.barangays}
          onChange={set}
        />
      </Section>

      <Section title={t(`${k}.schedule`)}>
        {lockedStart ? (
          <p className="text-xs text-muted-foreground">{t(`${k}.startLocked`)}</p>
        ) : null}
        <ScheduleFields id="ad" value={form} onChange={set} startLocked={lockedStart} />
      </Section>

      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || uploading}>
          {t(ad ? `${k}.saveChanges` : `${k}.save`)}
        </Button>
        <Button variant="outline" asChild>
          <Link href={back}>{t(`${k}.cancel`)}</Link>
        </Button>
      </div>
    </form>
  );
}
