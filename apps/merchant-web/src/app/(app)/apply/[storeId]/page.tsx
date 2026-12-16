import { redirect } from 'next/navigation';
import { NoAccess } from '@/components/no-access';
import { getApplication } from '@/lib/application';
import { APPLY_STEPS, applyPath, canEditApplication } from '@/lib/apply';

/** Carries on at the first unfinished step. */
export default async function ApplyIndex({ params }: PageProps<'/apply/[storeId]'>) {
  const { storeId } = await params;
  const app = await getApplication(storeId);
  if (!app) return <NoAccess />;
  const next = canEditApplication(app.profile.status)
    ? APPLY_STEPS.find((s) => !app.done.includes(s))
    : undefined;
  redirect(applyPath(storeId, next ?? 'status'));
}
