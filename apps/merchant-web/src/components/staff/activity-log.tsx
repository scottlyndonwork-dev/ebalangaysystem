'use client';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import type { CursorPage, MerchantStaff, StaffActivity } from '@ebalangay/shared';
import { Button, Label, Select } from '@ebalangay/ui-web';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { FormError } from '@/components/code-form';
import { formatDateTime } from '@/lib/format';
import { isKnownAction, staffPath } from '@/lib/staff';
import { useErrorText } from '@/lib/use-error-text';

const EVERYONE = 'all';

/** `person` is the staff member whose changes are shown; the choice is kept in the URL. */
export function ActivityLog({
  storeId,
  staff,
  person,
  firstPage,
  locale,
}: {
  storeId: string;
  staff: readonly Pick<MerchantStaff, 'id' | 'displayName'>[];
  person: string | null;
  firstPage: CursorPage<StaffActivity>;
  locale: Locale;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const router = useRouter();
  const errorText = useErrorText();
  const list = useInfiniteQuery({
    queryKey: queryKeys.merchants.activity(storeId, { person }),
    queryFn: ({ pageParam, signal }) =>
      api.merchants.activity(
        storeId,
        {
          ...(person ? { staffId: person } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    initialData: { pages: [firstPage], pageParams: [null] },
    staleTime: 0,
  });
  const items = list.data.pages.flatMap((p) => p.items);
  const choose = (value: string) => {
    const path = staffPath(storeId, 'activity');
    router.push(value === EVERYONE ? path : `${path}?person=${encodeURIComponent(value)}`);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex max-w-xs flex-col gap-1.5">
        <Label htmlFor="activity-person">{t('staff.person')}</Label>
        <Select
          id="activity-person"
          value={person ?? EVERYONE}
          onValueChange={choose}
          options={[
            { value: EVERYONE, label: t('staff.everyone') },
            ...staff.map((s) => ({ value: s.id, label: s.displayName })),
          ]}
        />
      </div>
      {items.length ? (
        <ul aria-label={t('staff.activityTitle')} className="divide-y rounded-md border">
          {items.map((a) => (
            <li key={a.id} className="px-3 py-2 text-sm">
              <p className="break-words font-medium">
                {isKnownAction(a.action)
                  ? t(`staff.actions.${a.action}`, { name: a.targetName ?? t('staff.someone') })
                  : t('staff.otherChange')}
              </p>
              <p className="text-muted-foreground">
                {a.byPlatform ? t('common:appName') : (a.actorName ?? t('staff.formerMember'))}
                {' · '}
                <time dateTime={a.createdAt}>{formatDateTime(a.createdAt, locale)}</time>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('staff.noActivity')}</p>
      )}
      <FormError>{list.error ? errorText(list.error) : null}</FormError>
      {list.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('staff.older')}
        </Button>
      ) : null}
    </div>
  );
}
