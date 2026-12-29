// Decides what goes into a request. Sample data and uploaded files are never mixed: a sample record in
// another hotel's handover would be a statement its input does not support.
export type Input = { hotel: unknown; events: unknown; proseText: string; notes: string[] };

/** `null` means the file was not chosen. Both null is the sample week. */
export function buildInput(eventsFile: string | null, logFile: string | null, sample: { events: string; log: string }): Input {
  const useSample = eventsFile === null && logFile === null;
  const eventsText = useSample ? sample.events : eventsFile;
  const parsed = eventsText === null ? {} : JSON.parse(eventsText);
  const notes: string[] = [];
  if (!useSample && eventsFile === null) notes.push("No events.json was uploaded: only your night log was used.");
  if (!useSample && logFile === null) notes.push("No night log was uploaded: only your events were used.");
  if (!parsed.hotel) notes.push("No hotel details were uploaded: the 07:00 cutoff assumes UTC+08:00.");
  return {
    hotel: parsed.hotel ?? { id: "uploaded", name: "Uploaded records", timezone: "+08:00" },
    events: Array.isArray(parsed) ? parsed : (parsed.events ?? []),
    proseText: (useSample ? sample.log : logFile) ?? "",
    notes,
  };
}
