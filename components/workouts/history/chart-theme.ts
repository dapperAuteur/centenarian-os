// components/workouts/history/chart-theme.ts
// One look for the workout history charts. A single series per chart, so one
// color: the app's action blue (sky-600), which passes the palette checks on
// a white surface (lightness band, chroma, 3:1 contrast). Text never wears it.

export const SERIES = '#0284c7';
export const SERIES_HOVER = '#0369a1';
export const GRID = '#e5e7eb';
export const TEXT_PRIMARY = '#191919';
export const TEXT_SECONDARY = '#4b5563';
export const SURFACE = '#ffffff';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const DAY_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** A YYYY-MM-DD date as a position on a time axis (noon UTC, so no zone shifts it a day). */
export const dateToTime = (date: string): number => Date.parse(`${date.slice(0, 10)}T12:00:00Z`);

export const formatDay = (time: number): string => DAY.format(new Date(time));
export const formatDayYear = (date: string): string => DAY_YEAR.format(new Date(dateToTime(date)));

/** Axis ticks: in full under 10,000, compact from there (10K, 12.5K). */
export function formatTick(value: number, compact: boolean): string {
  if (!compact) return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
}
