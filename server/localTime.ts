// Calendar arithmetic in a company's own time zone (the server itself runs on UTC).
// A "day" is a whole number of days since 1970, as read off a calendar in that zone.

const HOUR = 3_600_000;

export function localTime(date: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { day: Date.UTC(get("year"), get("month") - 1, get("day")) / (24 * HOUR), minutes: get("hour") * 60 + get("minute") };
}

/** The day a close belongs to: one finished shortly after midnight still counts for the day before. */
export const businessDay = (date: Date, timeZone: string) => localTime(new Date(date.getTime() - 4 * HOUR), timeZone).day;

export const weekday = (day: number) => new Date(day * 24 * HOUR).getUTCDay(); // 0 = Sunday

export const dayLabel = (day: number) => new Date(day * 24 * HOUR).toLocaleDateString("en-US", { timeZone: "UTC" });

export const minutesOfDay = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

export function nextOpenDay(after: number, openDays: number[]): number | null {
  for (let day = after + 1; day <= after + 7; day++) if (openDays.includes(weekday(day))) return day;
  return null;
}
