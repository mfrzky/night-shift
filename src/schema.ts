import { z } from "zod";
import { isRealDate } from "./time.ts";

const timestamp = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/, "must be ISO 8601 with offset")
  .refine((v) => isRealDate(v.slice(0, 10)) && !Number.isNaN(Date.parse(v)), "is not a real date/time");

const event = z.object({
  id: z.string().min(1).max(100),
  timestamp,
  type: z.string().max(100),
  room: z.string().max(20).nullable().default(null),
  guest: z.string().max(200).nullable().default(null),
  description: z.string().min(1).max(4000),
  status: z.string().max(40),
});

export const handoverRequest = z.object({
  hotel: z.object({
    id: z.string().min(1).max(100),
    name: z.string().max(200),
    timezone: z.string().regex(/^[+-](0\d|1[0-4]):[0-5]\d$/, "must be an offset such as +08:00"),
  }),
  events: z
    .array(event)
    .max(500)
    .refine((list) => new Set(list.map((e) => e.id)).size === list.length, "event ids must be unique"),
  proseText: z.string().max(30_000),
  morningDate: z.string().refine(isRealDate, "must be a real date, YYYY-MM-DD"),
});

export type HandoverRequest = z.infer<typeof handoverRequest>;
export type HotelEvent = HandoverRequest["events"][number];
