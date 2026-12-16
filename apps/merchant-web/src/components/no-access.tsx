import { getT } from '@/lib/locale';
import { Notice } from './notice';

export async function NoAccess() {
  const t = await getT();
  return <Notice title={t('merchant:noAccess.title')} body={t('merchant:noAccess.body')} />;
}
