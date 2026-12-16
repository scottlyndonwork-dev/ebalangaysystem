import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ApplicationStatus } from '@/components/apply/application-status';
import { ApplyFrame } from '@/components/apply/apply-frame';
import { BasicsForm } from '@/components/apply/basics-form';
import { DocumentsStep } from '@/components/apply/documents-step';
import { HoursStep } from '@/components/apply/hours-step';
import { LocationForm } from '@/components/apply/location-form';
import { PayoutStep } from '@/components/apply/payout-step';
import { PlanStep } from '@/components/apply/plan-step';
import { NoAccess } from '@/components/no-access';
import { type Application, getApplication } from '@/lib/application';
import { applyPath, type ApplyStep, canEditApplication, isApplyStep } from '@/lib/apply';
import { getLocale, getT } from '@/lib/locale';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:apply.title') };
}

export default async function ApplyStepPage({ params }: PageProps<'/apply/[storeId]/[step]'>) {
  const { storeId, step } = await params;
  if (step !== 'status' && !isApplyStep(step)) notFound();
  const app = await getApplication(storeId);
  if (!app) return <NoAccess />;
  if (step === 'status') {
    return (
      <ApplyFrame storeId={storeId} page="status" done={app.done} status={app.profile.status}>
        <ApplicationStatus app={app} />
      </ApplyFrame>
    );
  }
  if (!canEditApplication(app.profile.status)) redirect(applyPath(storeId, 'status'));
  return (
    <ApplyFrame storeId={storeId} page={step} done={app.done} status={app.profile.status}>
      <StepBody step={step} app={app} />
    </ApplyFrame>
  );
}

async function StepBody({ step, app }: { step: ApplyStep; app: Application }) {
  const locale = await getLocale();
  const { profile } = app;
  switch (step) {
    case 'basics':
      return <BasicsForm store={profile} phone={profile.phone} />;
    case 'documents':
      return (
        <DocumentsStep
          storeId={profile.id}
          businessType={profile.businessType}
          documents={app.documents}
          locale={locale}
        />
      );
    case 'location':
      return <LocationForm store={profile} />;
    case 'hours':
      return <HoursStep storeId={profile.id} hours={app.hours} locale={locale} />;
    case 'payout':
      return <PayoutStep storeId={profile.id} accounts={app.payoutAccounts} />;
    case 'plan':
      return <PlanStep storeId={profile.id} plan={app.plan} />;
  }
}
