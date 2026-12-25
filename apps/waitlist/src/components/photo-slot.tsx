import Image from 'next/image';
import { photos } from '@/lib/photos';

/** A real store photo when one is set in lib/photos.ts; nothing otherwise. */
export function PhotoSlot({
  slot,
  className = '',
}: {
  slot: keyof typeof photos;
  className?: string;
}) {
  const photo = photos[slot];
  if (!photo) return null;
  return (
    <Image
      src={photo.src}
      alt={photo.alt}
      width={800}
      height={600}
      sizes="(min-width: 768px) 40vw, 100vw"
      className={`h-auto w-full rounded-[var(--radius-card)] object-cover ${className}`}
    />
  );
}
