import { timeOfDaySchema } from '@ebalangay/shared';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const seconds = z.number().int().min(5).max(3600);
const metres = z.number().int().min(100).max(50_000);

/** Manila-time window; end earlier than start runs past midnight. */
export const peakWindowSchema = z.object({ start: timeOfDaySchema, end: timeOfDaySchema });
export type PeakWindow = z.infer<typeof peakWindowSchema>;

/** Dispatch knobs (platform_settings rows, snake_case keys). */
export const dispatchSettingsSchema = z.object({
  /** A rider has this long to accept an offer. */
  dispatchOfferTimeoutSeconds: seconds,
  /** One search round (one radius) runs this long before the radius widens. */
  dispatchSearchTimeoutSeconds: seconds,
  /** Search radii in order; after the last one times out, ops is alerted. */
  dispatchRadiiM: z.array(metres).min(1).max(10),
  /** A rider may hold at most this many active deliveries. */
  dispatchMaxConcurrent: z.number().int().min(1).max(5),
  /** After a decline or an expired offer the rider gets no offers for this long. */
  dispatchCooldownSeconds: z.number().int().min(0).max(3600),
  /** Riders whose last GPS ping is older than this are not candidates. */
  dispatchPingFreshSeconds: seconds,
  /** Rider travel time to the store when no rider position is known. */
  dispatchFallbackTravelMinutes: z.number().int().min(0).max(120),
  /** Riders within the same distance band rank by rating, then load. */
  dispatchDistanceBandM: z.number().int().min(50).max(5000),
  dispatchPeakWindows: z.array(peakWindowSchema).max(10),
  /** During peak windows riders at or above this Trust Score move up one distance band. */
  dispatchPeakTrustMin: z.number().int().min(0).max(100),
  /** Batch only when the new pickup is this close to an existing pickup. */
  dispatchBatchPickupRadiusM: metres,
  /** ...and the combined route adds less than this. */
  dispatchBatchMaxAddedMinutes: z.number().int().min(0).max(60),
  dispatchBatchMaxOrders: z.number().int().min(1).max(5),
  /** Order total at or above this needs a delivery code (centavos). */
  dispatchOtpThresholdCentavos: z.number().int().min(0).max(100_000_000),
  /** Customers with this many failed/refused deliveries in the lookback need a code. */
  dispatchOtpFailedDeliveries: z.number().int().min(1).max(100),
  dispatchOtpLookbackDays: z.number().int().min(1).max(365),
  /** Wrong codes allowed before the leg locks and ops is alerted. */
  dispatchOtpMaxAttempts: z.number().int().min(1).max(20),
  /** Trust Score looks back this far. */
  dispatchTrustWindowDays: z.number().int().min(1).max(365),
  /** Riders with fewer answered offers in the window keep the neutral score. */
  dispatchTrustMinOffers: z.number().int().min(0).max(1000),
});
export type DispatchSettings = z.infer<typeof dispatchSettingsSchema>;

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  dispatchOfferTimeoutSeconds: 30,
  dispatchSearchTimeoutSeconds: 90,
  dispatchRadiiM: [3000, 5000, 8000],
  dispatchMaxConcurrent: 2,
  dispatchCooldownSeconds: 120,
  dispatchPingFreshSeconds: 120,
  dispatchFallbackTravelMinutes: 8,
  dispatchDistanceBandM: 500,
  dispatchPeakWindows: [
    { start: '11:00', end: '13:30' },
    { start: '17:30', end: '20:30' },
  ],
  dispatchPeakTrustMin: 70,
  dispatchBatchPickupRadiusM: 1000,
  dispatchBatchMaxAddedMinutes: 10,
  dispatchBatchMaxOrders: 2,
  dispatchOtpThresholdCentavos: 200_000,
  dispatchOtpFailedDeliveries: 2,
  dispatchOtpLookbackDays: 90,
  dispatchOtpMaxAttempts: 5,
  dispatchTrustWindowDays: 30,
  dispatchTrustMinOffers: 10,
};

export const loadDispatchSettings = (db: Db | Tx): Promise<DispatchSettings> =>
  loadSettings(db, dispatchSettingsSchema, DEFAULT_DISPATCH_SETTINGS);
