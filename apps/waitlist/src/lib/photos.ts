/**
 * Slots for real photos of Butuan stores, taken with permission. Put the file in
 * apps/waitlist/public/photos/ and set its path and alt text here; an empty slot shows nothing.
 * No stock photos.
 */
export interface Photo {
  src: string;
  alt: string;
}

export const photos: Record<'heroCustomer' | 'heroBusiness' | 'story' | 'partner', Photo | null> = {
  heroCustomer: null,
  heroBusiness: null,
  story: null,
  /** Business banner: a Butuan store owner at their store, with their written permission. */
  partner: null,
};
