import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const minutes = z
  .number()
  .int()
  .min(1)
  .max(24 * 60);

/** Rider safety knobs (platform_settings rows, snake_case keys). */
export const safetySettingsSchema = z.object({
  /** Online this long in a shift without a passed helmet selfie: remind once. */
  safetySelfieReminderMinutes: minutes,
  /** ...and this long: set the rider offline (only while not on a delivery). */
  safetyAutoOfflineMinutes: minutes,
  /** Active delivery with no GPS ping for this long: alert ops. */
  safetyGpsStaleMinutes: minutes,
  /** Picked up, past ETA, and moved less than safetyMoveThresholdM for this long: "Are you okay?". */
  safetyStillMinutes: minutes,
  /** Movement below this many metres counts as not moving. */
  safetyMoveThresholdM: z.number().int().min(10).max(1000),
  /** No answer to "Are you okay?" within this long: alert ops. */
  safetyOkTimeoutMinutes: minutes,
  /** ETA push-back per incident severity. */
  safetyIncidentDelayMinutes: z.object({
    low: z.number().int().min(0).max(240),
    medium: z.number().int().min(0).max(240),
    high: z.number().int().min(0).max(240),
    critical: z.number().int().min(0).max(240),
  }),
});
export type SafetySettings = z.infer<typeof safetySettingsSchema>;

export const DEFAULT_SAFETY_SETTINGS: SafetySettings = {
  safetySelfieReminderMinutes: 15,
  safetyAutoOfflineMinutes: 30,
  safetyGpsStaleMinutes: 10,
  safetyStillMinutes: 10,
  safetyMoveThresholdM: 50,
  safetyOkTimeoutMinutes: 5,
  safetyIncidentDelayMinutes: { low: 5, medium: 10, high: 20, critical: 30 },
};

export const loadSafetySettings = (db: Db | Tx) =>
  loadSettings(db, safetySettingsSchema, DEFAULT_SAFETY_SETTINGS);
