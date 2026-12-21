'use client';
import type { Locale } from '@ebalangay/i18n';
import { useTranslation } from '@ebalangay/i18n/react';
import { cn } from '@ebalangay/ui-web';
import { formatTime } from '@/lib/format';
import { DAY_ORDER } from '@/lib/hours';
import { type Block, dayKey, type MenuWindow, toTime, weekLayout } from '@/lib/menu-schedules';
import { useTimeRange } from './use-time-range';

const HOUR_PX = 32;
const COLUMNS = 'grid grid-cols-[4.5rem_repeat(7,minmax(5.5rem,1fr))]';
const TONES = [
  'border-l-accent bg-accent-soft',
  'border-l-primary bg-primary-soft',
  'border-l-info bg-info-soft',
  'border-l-danger bg-danger-soft',
] as const;

/** The week as a calendar. An empty place adds a window there, a window opens for changes. */
export function WeekGrid({
  windows,
  locale,
  onAdd,
  onEdit,
}: {
  windows: readonly MenuWindow[];
  locale: Locale;
  onAdd: (day: number, hour: number) => void;
  onEdit: (window: MenuWindow) => void;
}) {
  const { t } = useTranslation('merchant');
  const { firstHour, days } = weekLayout(windows);
  const hours = Array.from({ length: 24 - firstHour }, (_, i) => firstHour + i);
  return (
    <div className="overflow-x-auto rounded-md border">
      <div className="min-w-max">
        <div className={cn(COLUMNS, 'border-b text-center text-xs font-medium')}>
          <span />
          {DAY_ORDER.map((day) => (
            <span key={day} className="border-l px-1 py-2">
              {t(`days.${dayKey(day)}`)}
            </span>
          ))}
        </div>
        <div className={COLUMNS} style={{ height: hours.length * HOUR_PX }}>
          <div className="text-right text-xs text-muted-foreground">
            {hours.map((hour) => (
              <div key={hour} className="pr-2 pt-0.5" style={{ height: HOUR_PX }}>
                {formatTime(toTime(hour * 60), locale)}
              </div>
            ))}
          </div>
          {DAY_ORDER.map((day) => (
            <div key={day} className="relative border-l">
              {/* For pointers only: with a keyboard, "Add a window" does the same. */}
              <button
                type="button"
                aria-hidden
                tabIndex={-1}
                data-day={day}
                className="absolute inset-0 cursor-pointer hover:bg-surface"
                style={{
                  backgroundImage: 'linear-gradient(var(--border) 1px, transparent 1px)',
                  backgroundSize: `100% ${HOUR_PX}px`,
                }}
                onClick={(e) =>
                  onAdd(day, Math.min(23, firstHour + Math.floor(e.nativeEvent.offsetY / HOUR_PX)))
                }
              />
              {days[day]?.blocks.map((block) => (
                <WindowBlock
                  key={`${block.window.ids.join()}:${block.startDay}:${block.from}`}
                  block={block}
                  lanes={days[day]?.lanes ?? 1}
                  tone={TONES[windows.indexOf(block.window) % TONES.length] ?? TONES[0]}
                  top={(block.from / 60 - firstHour) * HOUR_PX}
                  height={((block.to - block.from) / 60) * HOUR_PX}
                  locale={locale}
                  onEdit={onEdit}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WindowBlock({
  block: { window: w, startDay, lane },
  lanes,
  tone,
  top,
  height,
  locale,
  onEdit,
}: {
  block: Block;
  lanes: number;
  tone: string;
  top: number;
  height: number;
  locale: Locale;
  onEdit: (window: MenuWindow) => void;
}) {
  const { t } = useTranslation('merchant');
  const range = useTimeRange(locale)(w);
  const label = `${w.name}, ${t(`days.${dayKey(startDay)}`)}, ${range}`;
  return (
    <button
      type="button"
      aria-label={w.isActive ? label : `${label}, ${t('schedules.off')}`}
      title={label}
      onClick={() => onEdit(w)}
      className={cn(
        'absolute flex flex-col overflow-hidden rounded-sm border border-l-4 px-1 py-0.5 text-left text-xs leading-tight text-foreground hover:brightness-95',
        tone,
        !w.isActive && 'border-dashed opacity-70',
      )}
      style={{
        top: top + 1,
        height: Math.max(height - 2, 16),
        left: `calc(${(lane / lanes) * 100}% + 1px)`,
        width: `calc(${100 / lanes}% - 2px)`,
      }}
    >
      <span className="block break-words font-medium">{w.name}</span>
      {height >= 2 * HOUR_PX ? <span className="block">{range}</span> : null}
    </button>
  );
}
