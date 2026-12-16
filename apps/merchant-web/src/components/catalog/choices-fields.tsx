'use client';
import { useTranslation } from '@ebalangay/i18n/react';
import { Button, Label, Switch } from '@ebalangay/ui-web';
import { useId } from 'react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { emptyGroup, emptyOption } from '@/lib/product-form';
import { CountField, PriceField, SwitchField, TextField, useProductForm } from './editor-fields';

/** Questions the customer answers while ordering, such as add-ons or a sauce. */
export function ChoicesFields() {
  const { t } = useTranslation('merchant');
  const { control } = useProductForm();
  const { fields, append, remove } = useFieldArray({ control, name: 'modifierGroups' });
  return (
    <div className="flex flex-col gap-4">
      {fields.map((row, i) => (
        <GroupFields key={row.id} index={i} onRemove={() => remove(i)} />
      ))}
      <div>
        <Button
          variant="outline"
          disabled={fields.length >= 20}
          onClick={() => append(emptyGroup())}
        >
          {t('catalog.editor.addGroup')}
        </Button>
      </div>
    </div>
  );
}

function GroupFields({ index: g, onRemove }: { index: number; onRemove: () => void }) {
  const { t } = useTranslation('merchant');
  const id = useId();
  const { control, setValue } = useProductForm();
  const { fields, append, remove } = useFieldArray({
    control,
    name: `modifierGroups.${g}.options`,
  });
  // Still required while the number is being retyped.
  const required = useWatch({ control, name: `modifierGroups.${g}.minSelect` }) !== 0;
  const title = t('catalog.editor.group', { number: g + 1 });
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-4 rounded-md border p-4">
      <TextField
        name={`modifierGroups.${g}.name`}
        label={t('catalog.editor.groupName')}
        hint={t('catalog.editor.groupNameHint')}
        maxLength={80}
      />
      <div className="flex items-center gap-3">
        <Switch
          id={id}
          checked={required}
          onCheckedChange={(on) =>
            setValue(`modifierGroups.${g}.minSelect`, on ? 1 : 0, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }
        />
        <Label htmlFor={id}>{t('catalog.editor.required')}</Label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {required ? (
          <CountField name={`modifierGroups.${g}.minSelect`} label={t('catalog.editor.atLeast')} />
        ) : null}
        <CountField name={`modifierGroups.${g}.maxSelect`} label={t('catalog.editor.atMost')} />
      </div>
      {fields.map((row, o) => {
        const option = t('catalog.editor.option', { number: o + 1 });
        return (
          <div
            key={row.id}
            role="group"
            aria-label={option}
            className="grid items-start gap-3 border-t pt-4 sm:grid-cols-[1fr_10rem_auto]"
          >
            <TextField
              name={`modifierGroups.${g}.options.${o}.name`}
              label={t('catalog.editor.optionName')}
              maxLength={80}
            />
            <PriceField
              name={`modifierGroups.${g}.options.${o}.priceDeltaCentavos`}
              label={t('catalog.editor.extraPrice')}
              allowNegative
            />
            <div className="flex items-center gap-3 sm:mt-5 sm:h-10">
              <SwitchField
                name={`modifierGroups.${g}.options.${o}.isAvailable`}
                label={t('catalog.products.available')}
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={fields.length < 2}
                aria-label={t('catalog.editor.removeNamed', { name: option })}
                onClick={() => remove(o)}
              >
                {t('catalog.editor.remove')}
              </Button>
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap justify-between gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={fields.length >= 50}
          onClick={() => append(emptyOption())}
        >
          {t('catalog.editor.addOption')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('catalog.editor.removeNamed', { name: title })}
          onClick={onRemove}
        >
          {t('catalog.editor.removeGroup')}
        </Button>
      </div>
    </div>
  );
}
