/** Dates and numbers, English (en-GB: "13 November 2026"), always in UTC. */
const long = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const medium = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const monthYear = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const number = new Intl.NumberFormat("en-GB");

/** "13 November 2026" */
export const formatDate = (d: Date): string => long.format(d);
/** "13 Nov" */
export const formatDayMonth = (d: Date): string => short.format(d);
/** "13 Nov 2026" */
export const formatShort = (d: Date): string => medium.format(d);
/** "Jun 2026" */
export const formatMonthYear = (d: Date): string => monthYear.format(d);
/** "1,509" */
export const formatNumber = (n: number): string => number.format(n);
/** YYYY-MM-DD for <time datetime> and machine output. */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
