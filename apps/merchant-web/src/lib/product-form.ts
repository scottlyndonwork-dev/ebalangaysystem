import {
  type CreateProductInput,
  dietaryTagSchema,
  MAX_PRODUCT_DESCRIPTION,
  type Product,
  type UpdateProductInput,
} from '@ebalangay/shared';
import { z } from 'zod';

/** What can be wrong with an answer; each has its sentence in catalog.editor.errors. */
export type Problem =
  'name' | 'price' | 'compareAt' | 'count' | 'choices' | 'maxBelowMin' | 'tooFewOptions';
const says = (problem: Problem) => problem;

const name = (max: number) => z.string().trim().min(1, says('name')).max(max);
const price = z
  .number()
  .nullable()
  .pipe(z.number({ error: says('price') }));
const sku = z.string().trim().max(64);
/** Empty = not filled in. */
const openingStock = z.number().int().min(0).max(1_000_000, says('count')).nullable();
const choices = (min: number) =>
  z
    .number()
    .nullable()
    .pipe(
      z
        .number({ error: says('choices') })
        .int()
        .min(min, says('choices'))
        .max(20, says('choices')),
    );

/**
 * The editor's answers. Nothing typed yet is null. `savedId` is missing on what the server doesn't
 * know yet; it isn't called `id` because the form library keeps its own id on every row.
 */
export const productFormSchema = z
  .object({
    name: name(120),
    description: z.string().trim().max(MAX_PRODUCT_DESCRIPTION),
    categoryId: z.string().nullable(),
    basePriceCentavos: z.number().nullable(),
    compareAtPriceCentavos: z.number().nullable(),
    sku,
    isAvailable: z.boolean(),
    isFeatured: z.boolean(),
    isKey: z.boolean(),
    dietaryTags: z.array(dietaryTagSchema),
    trackInventory: z.boolean(),
    openingStock,
    variants: z
      .array(
        z.object({
          savedId: z.string().optional(),
          name: name(80),
          priceCentavos: price,
          sku,
          isAvailable: z.boolean(),
          openingStock,
        }),
      )
      .max(50),
    modifierGroups: z
      .array(
        z
          .object({
            savedId: z.string().optional(),
            name: name(80),
            /** 0 = the customer may skip it. */
            minSelect: choices(0),
            maxSelect: choices(1),
            options: z
              .array(
                z.object({
                  savedId: z.string().optional(),
                  name: name(80),
                  priceDeltaCentavos: z
                    .number()
                    .nullable()
                    .transform((v) => v ?? 0),
                  isAvailable: z.boolean(),
                }),
              )
              .min(1)
              .max(50),
          })
          .refine((g) => g.minSelect <= g.maxSelect, {
            path: ['maxSelect'],
            error: says('maxBelowMin'),
          })
          // Customers could never order it.
          .refine((g) => g.minSelect <= g.options.length, {
            path: ['minSelect'],
            error: says('tooFewOptions'),
          }),
      )
      .max(20),
  })
  .refine((v) => v.variants.length > 0 || v.basePriceCentavos !== null, {
    path: ['basePriceCentavos'],
    error: says('price'),
  })
  .refine(
    (v) => {
      const sold = v.variants.length
        ? Math.min(...v.variants.map((x) => x.priceCentavos))
        : v.basePriceCentavos;
      return v.compareAtPriceCentavos === null || sold === null || v.compareAtPriceCentavos > sold;
    },
    { path: ['compareAtPriceCentavos'], error: says('compareAt') },
  );
export type ProductFormInput = z.input<typeof productFormSchema>;
export type ProductFormOutput = z.output<typeof productFormSchema>;

export const emptyVariant = (): ProductFormInput['variants'][number] => ({
  name: '',
  priceCentavos: null,
  sku: '',
  isAvailable: true,
  openingStock: null,
});
export const emptyOption = (): ProductFormInput['modifierGroups'][number]['options'][number] => ({
  name: '',
  priceDeltaCentavos: null,
  isAvailable: true,
});
export const emptyGroup = (): ProductFormInput['modifierGroups'][number] => ({
  name: '',
  minSelect: 0,
  maxSelect: 1,
  options: [emptyOption()],
});

/** The editor's starting answers; null = a new product. */
export function productFormValues(p: Product | null): ProductFormInput {
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    categoryId: p?.categoryId ?? null,
    basePriceCentavos: p?.basePriceCentavos ?? null,
    compareAtPriceCentavos: p?.compareAtPriceCentavos ?? null,
    sku: p?.sku ?? '',
    isAvailable: p?.isAvailable ?? true,
    isFeatured: p?.isFeatured ?? false,
    isKey: p?.isKey ?? false,
    dietaryTags: p?.dietaryTags ?? [],
    trackInventory: p?.trackInventory ?? false,
    openingStock: null,
    variants: (p?.variants ?? []).map((v) => ({
      savedId: v.id,
      name: v.name,
      priceCentavos: v.priceCentavos,
      sku: v.sku ?? '',
      isAvailable: v.isAvailable,
      openingStock: null,
    })),
    modifierGroups: (p?.modifierGroups ?? []).map((g) => ({
      savedId: g.id,
      name: g.name,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      options: g.options.map((o) => ({
        savedId: o.id,
        name: o.name,
        priceDeltaCentavos: o.priceDeltaCentavos,
        isAvailable: o.isAvailable,
      })),
    })),
  };
}

/** Stock the server already counts; that changes on the inventory page, not here. */
export const countsProduct = (p: Product | null) =>
  Boolean(p?.trackInventory && p.variants.length === 0);
export const countsVariant = (p: Product | null, savedId: string | undefined) =>
  Boolean(p?.trackInventory && savedId);

const opening = (wanted: boolean, quantity: number | null) =>
  wanted && quantity !== null ? { initialStock: quantity } : {};

/** What to send for these answers. `saved` is the product as it is now, null for a new one. */
export function productInput(v: ProductFormOutput, saved: Product | null): CreateProductInput {
  const { trackInventory, variants } = v;
  return {
    name: v.name,
    description: v.description || null,
    categoryId: v.categoryId,
    // With variants this is only the "from" price.
    basePriceCentavos: variants.length
      ? Math.min(...variants.map((x) => x.priceCentavos))
      : (v.basePriceCentavos ?? 0),
    compareAtPriceCentavos: v.compareAtPriceCentavos,
    sku: v.sku || null,
    isAvailable: v.isAvailable,
    isFeatured: v.isFeatured,
    isKey: v.isKey,
    dietaryTags: v.dietaryTags,
    trackInventory,
    ...opening(trackInventory && !variants.length && !countsProduct(saved), v.openingStock),
    variants: variants.map((x) => ({
      ...(x.savedId ? { id: x.savedId } : {}),
      name: x.name,
      priceCentavos: x.priceCentavos,
      sku: x.sku || null,
      isAvailable: x.isAvailable,
      ...opening(trackInventory && !countsVariant(saved, x.savedId), x.openingStock),
    })),
    modifierGroups: v.modifierGroups.map((g) => ({
      ...(g.savedId ? { id: g.savedId } : {}),
      name: g.name,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      options: g.options.map((o) => ({
        ...(o.savedId ? { id: o.savedId } : {}),
        name: o.name,
        priceDeltaCentavos: o.priceDeltaCentavos,
        isAvailable: o.isAvailable,
      })),
    })),
  };
}

export const productUpdate = (v: ProductFormOutput, saved: Product): UpdateProductInput => ({
  ...productInput(v, saved),
  version: saved.version,
});

/**
 * Photos are saved one by one while the editor is open, and each raises the version. Ours is taken
 * over; a bigger jump means someone else changed the product, and saving must still notice that.
 */
export const withPhotosOf = (p: Product, next: Product): Product => ({
  ...p,
  images: next.images,
  version: next.version === p.version + 1 ? next.version : p.version,
});

/** The ids with `id` moved to the place of `overId`. */
export function moveTo(ids: readonly string[], id: string, overId: string): string[] {
  const target = ids.indexOf(overId);
  const rest = ids.filter((x) => x !== id);
  rest.splice(target, 0, id);
  return rest;
}
