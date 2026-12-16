import { redirect } from 'next/navigation';
import { settingsPath } from '@/lib/settings';

export default async function SettingsIndex({ params }: PageProps<'/s/[storeId]/settings'>) {
  redirect(settingsPath(encodeURIComponent((await params).storeId), 'profile'));
}
