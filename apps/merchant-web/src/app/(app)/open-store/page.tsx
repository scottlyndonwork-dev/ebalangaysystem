import type { Metadata } from 'next';
import { ApplyFrame } from '@/components/apply/apply-frame';
import { BasicsForm } from '@/components/apply/basics-form';
import { getT } from '@/lib/locale';
import { getMe } from '@/lib/server-api';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())('merchant:apply.title') };
}

/** Step 1 for a store that does not exist yet; saving creates the draft. */
export default async function OpenStorePage() {
  const me = await getMe();
  return (
    <ApplyFrame storeId={null} page="basics" done={[]}>
      <BasicsForm store={null} phone={me.phone ?? ''} />
    </ApplyFrame>
  );
}
