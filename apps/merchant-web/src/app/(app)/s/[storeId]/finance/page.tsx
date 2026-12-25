import { redirect } from 'next/navigation';
import { financePath } from '@/lib/finance';

export default async function FinanceIndex({ params }: PageProps<'/s/[storeId]/finance'>) {
  redirect(financePath(encodeURIComponent((await params).storeId), 'overview'));
}
