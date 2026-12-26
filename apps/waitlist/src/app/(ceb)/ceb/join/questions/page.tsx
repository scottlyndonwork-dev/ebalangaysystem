import { waitlistStrings } from '@ebalangay/i18n/waitlist';
import type { Metadata } from 'next';
import { SurveyFlow } from '@/components/join/survey-flow';

export const metadata: Metadata = {
  title: waitlistStrings('ceb').meta.questionsTitle,
  robots: { index: false, follow: false },
};

export default function Page() {
  return <SurveyFlow locale="ceb" />;
}
