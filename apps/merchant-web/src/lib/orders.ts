import {
  BOARD_ACTIVE_STATUSES,
  type BoardColumn,
  boardColumnOf,
  BoardColumn as Columns,
  addManilaDays,
  manilaDateKey,
  manilaWallTimeToUtc,
  MAX_ORDER_EXPORT_DAYS,
  type MerchantOrder,
  type OrderStatus,
} from '@ebalangay/shared';

export const ORDER_TABS = ['board', 'history'] as const;
export type OrderTab = (typeof ORDER_TABS)[number];

export const ordersPath = (storeId: string, tab: OrderTab = 'board') =>
  tab === 'board' ? `/s/${storeId}/orders` : `/s/${storeId}/orders/${tab}`;

/** Most orders one board shows; a store with more has a problem the board can't solve. */
export const BOARD_LIMIT = 100;
export const COMPLETED_LIMIT = 30;
/** Without live updates the board checks this often. */
export const BOARD_POLL_MS = 20_000;
/** New orders keep ringing this often until someone opens them. */
export const RING_AGAIN_MS = 30_000;

export const BOARD_COLUMNS: readonly BoardColumn[] = Object.values(Columns);

/** The board's first query: every live order. */
export const activeBoardQuery = { status: [...BOARD_ACTIVE_STATUSES], limit: BOARD_LIMIT };

const placedMs = (o: MerchantOrder) => Date.parse(o.placedAt ?? o.createdAt);

/**
 * Orders per column. Live columns run oldest first, the way a kitchen works through them;
 * completed runs newest first.
 */
export function groupBoard(
  active: readonly MerchantOrder[],
  completed: readonly MerchantOrder[],
): Record<BoardColumn, MerchantOrder[]> {
  const out = Object.fromEntries(BOARD_COLUMNS.map((c) => [c, [] as MerchantOrder[]])) as Record<
    BoardColumn,
    MerchantOrder[]
  >;
  for (const o of active) {
    const col = boardColumnOf(o);
    if (!col || col === 'completed') continue;
    out[col].push(o);
  }
  for (const col of BOARD_COLUMNS) out[col].sort((a, b) => placedMs(a) - placedMs(b));
  // A delivery in both lists (between two fetches) shows once, as completed.
  out.completed = completed
    .filter((o) => o.status === 'delivered')
    .sort(
      (a, b) => Date.parse(b.deliveredAt ?? b.updatedAt) - Date.parse(a.deliveredAt ?? a.updatedAt),
    );
  for (const col of BOARD_COLUMNS) {
    if (col !== 'completed')
      out[col] = out[col].filter((o) => !out.completed.some((d) => d.id === o.id));
  }
  return out;
}

/** Whole minutes since the order was placed, never negative. */
export const minutesSincePlaced = (o: MerchantOrder, now: number) =>
  Math.max(0, Math.floor((now - placedMs(o)) / 60_000));

/** When the kitchen promised the food: accepted at + prep time. Null before accepting. */
export function readyBy(o: MerchantOrder): Date | null {
  if (!o.confirmedAt || !o.prepTimeMinutes) return null;
  return new Date(Date.parse(o.confirmedAt) + o.prepTimeMinutes * 60_000);
}

/** Still cooking after the promised time. */
export function isLate(o: MerchantOrder, now: number): boolean {
  if (boardColumnOf(o) !== 'preparing') return false;
  const by = readyBy(o);
  return !!by && by.getTime() < now;
}

/** Order statuses as a store thinks of them. */
export const ORDER_GROUPS = {
  new: ['placed'],
  active: [
    'confirmed',
    'preparing',
    'ready',
    'rider_assigned',
    'rider_at_merchant',
    'picked_up',
    'on_the_way',
    'rider_nearby',
  ],
  delivered: ['delivered'],
  ended: ['cancelled', 'failed'],
} as const satisfies Record<string, readonly OrderStatus[]>;
export type OrderGroup = keyof typeof ORDER_GROUPS;
export const ORDER_GROUP_NAMES = Object.keys(ORDER_GROUPS) as OrderGroup[];

export const HISTORY_ROWS_PER_PAGE = 25;
/** The history opens on this many days, today included. */
export const HISTORY_DEFAULT_DAYS = 30;

/** Manila calendar days ("YYYY-MM-DD") the history shows by default. */
export function defaultHistoryDays(now: Date = new Date()): { from: string; to: string } {
  return {
    from: manilaDateKey(addManilaDays(now, -(HISTORY_DEFAULT_DAYS - 1))),
    to: manilaDateKey(now),
  };
}

/**
 * The API range for whole Manila days, `to` included; null when the days are out of order
 * or longer than one export may cover.
 */
export function historyRange(fromDay: string, toDay: string): { from: string; to: string } | null {
  const from = manilaWallTimeToUtc(fromDay);
  const to = addManilaDays(manilaWallTimeToUtc(toDay), 1);
  const days = (to.getTime() - from.getTime()) / 86_400_000;
  if (days < 1 || days > MAX_ORDER_EXPORT_DAYS) return null;
  return { from: from.toISOString(), to: to.toISOString() };
}
