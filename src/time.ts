// A handover for morning D covers everything up to D 07:00 in the hotel's offset.
const DAY = 86_400_000;

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

export function cutoffFor(morningDate: string, offset: string): number {
  return Date.parse(`${morningDate}T07:00:00${offset}`);
}

/** The morning on which the shift containing this instant ends. */
export function shiftMorning(timestampMs: number, offset: string): string {
  const sign = offset.startsWith("-") ? -1 : 1;
  const [h, m] = offset.slice(1).split(":").map(Number);
  const local = timestampMs + sign * (h * 60 + m) * 60_000;
  // Anything after 07:00 local belongs to the following morning.
  return new Date(local + DAY - 7 * 3_600_000 - 1).toISOString().slice(0, 10);
}
