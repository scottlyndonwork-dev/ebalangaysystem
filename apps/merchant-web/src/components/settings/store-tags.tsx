'use client';
import { useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import { MAX_STORE_TAGS, type MerchantProfile, type StoreTag } from '@ebalangay/shared';
import { Checkbox } from '@ebalangay/ui-web';
import { useState } from 'react';
import { SaveRow } from '@/components/save-row';
import { useSave } from '@/lib/use-save';
import { useStoreSaved } from '@/lib/use-store-saved';

export function StoreTags({
  store,
  choices,
}: {
  store: MerchantProfile;
  choices: readonly StoreTag[];
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const onSaved = useStoreSaved(store.id);
  const saving = useSave();
  const [slugs, setSlugs] = useState(() => store.tags.map((tag) => tag.slug));
  if (!choices.length) {
    return <p className="text-sm text-muted-foreground">{t('settings.tags.none')}</p>;
  }
  const full = slugs.length >= MAX_STORE_TAGS;
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {choices.map(({ slug, name }) => {
          const checked = slugs.includes(slug);
          return (
            <li key={slug}>
              <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <Checkbox
                  checked={checked}
                  disabled={full && !checked}
                  onCheckedChange={(on) =>
                    setSlugs(on === true ? [...slugs, slug] : slugs.filter((s) => s !== slug))
                  }
                />
                {name}
              </label>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-sm text-muted-foreground">
        {t('settings.tags.chosen', { chosen: slugs.length, max: MAX_STORE_TAGS })}
      </p>
      <SaveRow
        state={saving}
        label={t('settings.tags.save')}
        onClick={() => void saving.save(() => api.merchants.setTags(store.id, { slugs }), onSaved)}
      />
    </>
  );
}
