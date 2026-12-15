import type { TicketCategory, TicketPriority } from '@ebalangay/shared';
import { z } from 'zod';
import type { Db, Tx } from '../../db.js';
import { loadSettings } from '../../lib/settings.js';

const minutes = z.number().int().min(1).max(43_200);

/** Support targets in minutes, counted around the clock (platform_settings, snake_case keys). */
export const supportSettingsSchema = z.object({
  supportFirstResponseUrgentMinutes: minutes,
  supportFirstResponseHighMinutes: minutes,
  supportFirstResponseNormalMinutes: minutes,
  supportFirstResponseLowMinutes: minutes,
  supportResolutionUrgentMinutes: minutes,
  supportResolutionHighMinutes: minutes,
  supportResolutionNormalMinutes: minutes,
  supportResolutionLowMinutes: minutes,
  /** Unfinished tickets one person may have at a time. */
  supportMaxOpenTickets: z.number().int().min(1).max(100),
  /** A reply reopens a resolved ticket for this long. */
  supportReopenDays: z.number().int().min(0).max(90),
});
export type SupportSettings = z.infer<typeof supportSettingsSchema>;

export const DEFAULT_SUPPORT_SETTINGS: SupportSettings = {
  supportFirstResponseUrgentMinutes: 15,
  supportFirstResponseHighMinutes: 60,
  supportFirstResponseNormalMinutes: 240,
  supportFirstResponseLowMinutes: 1440,
  supportResolutionUrgentMinutes: 240,
  supportResolutionHighMinutes: 1440,
  supportResolutionNormalMinutes: 2880,
  supportResolutionLowMinutes: 5760,
  supportMaxOpenTickets: 10,
  supportReopenDays: 7,
};

export const loadSupportSettings = (db: Db | Tx) =>
  loadSettings(db, supportSettingsSchema, DEFAULT_SUPPORT_SETTINGS);

export interface SlaTargets {
  firstResponseMs: number;
  resolutionMs: number;
}

export function slaTargets(priority: TicketPriority, s: SupportSettings): SlaTargets {
  const [first, resolution] = {
    urgent: [s.supportFirstResponseUrgentMinutes, s.supportResolutionUrgentMinutes],
    high: [s.supportFirstResponseHighMinutes, s.supportResolutionHighMinutes],
    normal: [s.supportFirstResponseNormalMinutes, s.supportResolutionNormalMinutes],
    low: [s.supportFirstResponseLowMinutes, s.supportResolutionLowMinutes],
  }[priority] as [number, number];
  return { firstResponseMs: first * 60_000, resolutionMs: resolution * 60_000 };
}

/** Money and orders still on the way come first; an admin can change it. */
export function initialPriority(category: TicketCategory, orderIsLive: boolean): TicketPriority {
  return orderIsLive || category === 'payment' || category === 'refund' ? 'high' : 'normal';
}
