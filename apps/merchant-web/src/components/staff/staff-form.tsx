'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import {
  ALL_MERCHANT_PERMISSIONS,
  inviteStaffInputSchema,
  type MerchantStaff,
  merchantPermissionSchema,
  phPhoneTextSchema,
} from '@ebalangay/shared';
import {
  Checkbox,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Select,
  useZodForm,
} from '@ebalangay/ui-web';
import { useId } from 'react';
import { z } from 'zod';
import { AppForm } from '@/components/app-form';
import { SaveRow } from '@/components/save-row';
import { rolePermissions, STAFF_ROLES, staffChanges, staffRights, type Viewer } from '@/lib/staff';
import { useSave } from '@/lib/use-save';

const withPhone = (phone: z.ZodType<string, string>) =>
  inviteStaffInputSchema
    .pick({ displayName: true, rolePreset: true })
    .extend({ phone, permissions: z.array(merchantPermissionSchema).min(1) });
const addSchema = withPhone(phPhoneTextSchema);
/** The number is how someone signs in, so it can't be changed here. */
const editSchema = withPhone(z.string());

/** Adds a person, or changes `person`. */
export function StaffForm({
  storeId,
  viewer,
  person,
  onSaved,
}: {
  storeId: string;
  viewer: Viewer;
  person: MerchantStaff | null;
  onSaved: (saved: MerchantStaff) => void;
}) {
  const { t } = useTranslation('merchant');
  const api = useApiClient();
  const id = useId();
  const saving = useSave((err) =>
    isApiClientError(err) && err.code === 'CONFLICT'
      ? t(person ? 'staff.lastOwner' : 'staff.refused')
      : null,
  );
  const rights = person ? staffRights(person, viewer) : null;
  const canSetAccess = rights?.access ?? true;
  const form = useZodForm(person ? editSchema : addSchema, {
    // An error that appears on blur would move the dialog's button away from under the click.
    mode: 'onSubmit',
    defaultValues: {
      phone: '',
      displayName: person?.displayName ?? '',
      rolePreset: person?.rolePreset ?? 'cashier',
      permissions: person?.permissions ?? rolePermissions('cashier', viewer),
    },
  });

  const submit = ({ phone, ...values }: z.output<typeof addSchema>) =>
    saving.save(async () => {
      if (!person) return api.merchants.inviteStaff(storeId, { phone, ...values });
      const changes = staffChanges(person, values);
      return Object.keys(changes).length
        ? api.merchants.updateStaff(storeId, person.id, changes)
        : person;
    }, onSaved);

  return (
    <AppForm form={form} onSubmit={submit} className="flex flex-col gap-4">
      {person ? null : (
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('staff.phone')}</FormLabel>
              <FormControl>
                <Input
                  {...field}
                  type="tel"
                  autoComplete="off"
                  placeholder={t('login.phonePlaceholder')}
                />
              </FormControl>
              <FormMessage translate={() => t('login.phoneInvalid')} />
            </FormItem>
          )}
        />
      )}
      <FormField
        control={form.control}
        name="displayName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('staff.name')}</FormLabel>
            <FormControl>
              <Input {...field} maxLength={120} autoComplete="off" />
            </FormControl>
            <FormDescription>{t('staff.nameHint')}</FormDescription>
            <FormMessage translate={() => t('staff.nameRequired')} />
          </FormItem>
        )}
      />
      {canSetAccess ? (
        <>
          <FormField
            control={form.control}
            name="rolePreset"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('staff.role')}</FormLabel>
                <FormControl>
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      const role = STAFF_ROLES.find((r) => r === v);
                      if (!role) return;
                      field.onChange(role);
                      form.setValue('permissions', rolePermissions(role, viewer));
                      form.clearErrors('permissions');
                    }}
                    options={STAFF_ROLES.map((value) => ({
                      value,
                      label: t(`staff.roles.${value}`),
                    }))}
                  />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="permissions"
            render={({ field }) => (
              <FormItem>
                <div role="group" aria-labelledby={`${id}-access`}>
                  <p id={`${id}-access`} className="text-sm font-medium">
                    {t('staff.access')}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t(viewer.isOwner ? 'staff.accessHint' : 'staff.accessLimited')}
                  </p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {ALL_MERCHANT_PERMISSIONS.map((p) => (
                      <li key={p}>
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={field.value.includes(p)}
                            disabled={!viewer.permissions.includes(p)}
                            onCheckedChange={(on) =>
                              field.onChange(
                                on === true
                                  ? [...field.value, p]
                                  : field.value.filter((v) => v !== p),
                              )
                            }
                          />
                          {t(`staff.permissions.${p}`)}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
                <FormMessage translate={() => t('staff.accessRequired')} />
              </FormItem>
            )}
          />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {person?.rolePreset === 'owner'
            ? t('staff.ownerLocked')
            : t(rights?.isSelf ? 'staff.selfLocked' : 'staff.accessLimited')}
        </p>
      )}
      <SaveRow state={saving} label={t(person ? 'settings.save' : 'staff.add')} />
    </AppForm>
  );
}
