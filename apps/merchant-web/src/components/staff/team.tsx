'use client';
import { isApiClientError, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { MerchantStaff } from '@ebalangay/shared';
import { Button, cn, ConfirmDialog, Dialog } from '@ebalangay/ui-web';
import { useState } from 'react';
import { FormError } from '@/components/code-form';
import { isCustomAccess, staffRights, type Viewer } from '@/lib/staff';
import { useSave } from '@/lib/use-save';
import { useStoreSaved } from '@/lib/use-store-saved';
import { StaffForm } from './staff-form';

export function Team({
  storeId,
  staff,
  viewer,
}: {
  storeId: string;
  staff: readonly MerchantStaff[];
  viewer: Viewer;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const onSaved = useStoreSaved(storeId);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={t('staff.title')} className="flex flex-col gap-2">
        {staff.map((s) => (
          <Member key={s.id} person={s} viewer={viewer} onSaved={onSaved} />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <Dialog
          open={adding}
          onOpenChange={(open) => {
            setAdding(open);
            if (open) setAdded(null);
          }}
          trigger={<Button>{t('staff.add')}</Button>}
          title={t('staff.addTitle')}
          description={t('staff.addHint')}
          closeLabel={t('common:actions.close')}
        >
          <StaffForm
            storeId={storeId}
            viewer={viewer}
            person={null}
            onSaved={(saved) => {
              setAdding(false);
              setAdded(saved.displayName);
              onSaved();
            }}
          />
        </Dialog>
        <span role="status" className="text-sm text-primary">
          {added ? t('staff.added', { name: added }) : null}
        </span>
      </div>
    </div>
  );
}

function Member({
  person,
  viewer,
  onSaved,
}: {
  person: MerchantStaff;
  viewer: Viewer;
  onSaved: () => void;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const [editing, setEditing] = useState(false);
  const toggling = useSave((err) =>
    isApiClientError(err) && err.code === 'CONFLICT' ? t('staff.lastOwner') : null,
  );
  const busy = toggling.status === 'saving';
  const rights = staffRights(person, viewer);
  const name = person.displayName;
  const setActive = (isActive: boolean) =>
    toggling.save(
      () => api.merchants.updateStaff(person.merchantId, person.id, { isActive }),
      onSaved,
    );

  return (
    <li className="flex flex-col gap-2 rounded-md border px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className={cn('min-w-0 flex-1 basis-48', !person.isActive && 'opacity-60')}>
          <p className="break-words font-medium">
            {name}
            {rights.isSelf ? (
              <span className="ml-2 font-normal text-muted-foreground">{t('staff.you')}</span>
            ) : null}
          </p>
          <p className="text-muted-foreground">
            {t(`staff.roles.${person.rolePreset}`)}
            {isCustomAccess(person) ? ` (${t('staff.custom')})` : null}
            {person.phone ? ` · ${person.phone.replace(/^\+63/, '0')}` : null}
          </p>
        </div>
        {person.isActive ? null : (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
            {t('staff.off')}
          </span>
        )}
        <div className="flex gap-1">
          {rights.rename ? (
            <Dialog
              open={editing}
              onOpenChange={setEditing}
              trigger={
                <Button variant="ghost" size="sm" aria-label={t('staff.editPerson', { name })}>
                  {t('staff.edit')}
                </Button>
              }
              title={t('staff.editTitle', { name })}
              closeLabel={t('common:actions.close')}
            >
              <StaffForm
                storeId={person.merchantId}
                viewer={viewer}
                person={person}
                onSaved={() => {
                  setEditing(false);
                  onSaved();
                }}
              />
            </Dialog>
          ) : null}
          {!rights.toggle ? null : person.isActive ? (
            <ConfirmDialog
              trigger={
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-label={t('staff.turnOffPerson', { name })}
                >
                  {t('staff.turnOff')}
                </Button>
              }
              title={t('staff.turnOffTitle', { name })}
              description={t('staff.turnOffBody')}
              confirmLabel={t('staff.turnOff')}
              cancelLabel={t('common:actions.cancel')}
              destructive
              onConfirm={() => setActive(false)}
            />
          ) : (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              aria-label={t('staff.turnOnPerson', { name })}
              onClick={() => void setActive(true)}
            >
              {t('staff.turnOn')}
            </Button>
          )}
        </div>
      </div>
      <FormError>{toggling.error}</FormError>
    </li>
  );
}
