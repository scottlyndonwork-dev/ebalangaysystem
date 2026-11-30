import sharp from 'sharp';
import { AppError } from './errors.js';

/** Decompression-bomb guard: refuse anything over ~40 MP before decoding. */
export const MAX_INPUT_PIXELS = 40_000_000;
const ACCEPTED = ['jpeg', 'png', 'webp'];

/** Throws VALIDATION_FAILED unless `input` is a readable JPEG, PNG or WebP. */
export async function assertImage(input: Buffer, field = 'file'): Promise<void> {
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    throw new AppError('VALIDATION_FAILED', 'File is not a readable image', { field });
  }
  if (!format || !ACCEPTED.includes(format)) {
    throw new AppError('VALIDATION_FAILED', 'Use a JPEG, PNG or WebP image', { field });
  }
}

/**
 * A photo kept as evidence (delivery proof): re-encoded to WebP, up to 1600px, EXIF orientation
 * applied and all metadata (GPS included) stripped.
 */
export async function renderEvidencePhoto(input: Buffer, field = 'photo'): Promise<Buffer> {
  await assertImage(input, field);
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
}
