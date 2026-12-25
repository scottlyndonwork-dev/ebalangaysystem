import { shareImage, shareImageAlt, shareImageSize, shareImageType } from '@/lib/share-image';

export const alt = shareImageAlt('ceb', 'customer');
export const size = shareImageSize;
export const contentType = shareImageType;

export default function Image() {
  return shareImage('ceb', 'customer');
}
