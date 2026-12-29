import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync("data/events.json", "utf8"));
process.stdout.write(JSON.stringify({ hotel: data.hotel, events: data.events, proseText: readFileSync("data/night-logs.md", "utf8"), morningDate: process.argv[2] }));
