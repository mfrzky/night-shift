// Turns source ids and service warnings into words a hotel manager reads. Display only: the API is unchanged.
export type Source = { text: string; timestamp: string | null; shiftMorning: string | null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** "30 May, 00:45" for a logged record; "Night log 27 May, note 10" for the handwritten log. */
export function sourceLabel(id: string, source: Source): string {
  if (source.timestamp) return `${day(source.timestamp)}, ${source.timestamp.slice(11, 16)}`;
  const note = Number(id.match(/_(\d+)$/)?.[1] ?? 0);
  if (!source.shiftMorning) return `Night log (date not given), note ${note}`;
  const evening = new Date(Date.parse(`${source.shiftMorning}T00:00:00Z`) - 86_400_000).toISOString();
  return `Night log ${day(evening)}, note ${note}`;
}

const REWRITES: [RegExp, string][] = [
  [/: the log does not say which night.*$/, ": the night is not stated, so this may be newer than this handover."],
  [/: contains instructions aimed at.*$/, ": this note tries to give instructions to the system. Nothing was done; please read it."],
  [/: departure is given as a relative date.*$/, ": the check-out date is unclear. Please confirm it."],
  [/: timestamp .* is out of sequence.*$/, ": the recorded date looks wrong. Please check it."],
  [/: the writer did not confirm this.*$/, ": staff were not sure about this. Please check."],
  [/: not classified automatically.*$/, ": this could not be sorted automatically, so the original note is shown."],
  [/^Summary for (\S+) mentioned a number.*$/, "$1: the original note is shown instead of a summary."],
  [/^Possible conflict \([^)]*\): /, "Records may disagree: "],
  [/^Discarded a reference to unknown source.*$/, "Part of the automatic summary was left out."],
];

export function plainMessage(message: string, sources: Record<string, Source>): string {
  let text = REWRITES.reduce((current, [pattern, replacement]) => current.replace(pattern, replacement), message);
  // Longest first, so that one id is never replaced inside another.
  for (const id of Object.keys(sources).sort((a, b) => b.length - a.length)) {
    text = text.replace(new RegExp(`(?<![\\w-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "g"), () => sourceLabel(id, sources[id]));
  }
  return text;
}

/** Three-digit room numbers named in a line, leaving out amounts and times. */
export function roomsIn(text: string): string[] {
  return [...new Set(text.match(/(?<!(?:SGD|S\$|\$|Rp)\s?)(?<![\d.:,])\d{3}(?!\d|[.:,]\d)/g) ?? [])];
}
