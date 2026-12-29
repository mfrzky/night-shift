# Decisions

Built on 29 Dec 2026: started 14:07, first complete version pushed 14:39, then work on the browser view and the auditor until 15:47 (UTC+7). The code was written by an AI agent (Claude Code) under my
direction; I approved the plan before any code. Server preparation (Node, nginx, pm2, swap, firewall) was done
before the timer started.

## What was built, and what was skipped
Built: the endpoint, both input formats, cross-night reconciliation, a browser view with source evidence,
loading/error/retry, structured logs, tests, deployment behind nginx with pm2.

Skipped on purpose:
- React: one page with three lists does not need it. The first view was plain HTML/JS with no build step. After the
  core was done I had it rebuilt with Astro (static output, self-hosted fonts) to make it easier to scan. The
  brief did not ask for this; the cost is a build step on deploy.
- A database: each request carries the whole history, so the service is stateless apart from a small cache.
- Authentication and HTTPS: not asked for. Required before any real guest data.
- A local model: the server has 1 GB of RAM.

The page has four views over the same response (dashboard, all tasks, by room, night notes); the dashboard opens
first and lists what needs action. It is for a hotel manager, not a developer: it shows the sample week only, names sources by time or night
instead of by id, and words warnings plainly. Other data goes through the API, which still returns source ids.

## Reconciliation across nights
1. Each record is assigned to the morning its shift ends (anything after 07:00 belongs to the next morning).
   Records after the requested cutoff are removed first.
2. The model groups records into threads (one real-world issue), so a no-show, the charge and the later dispute
   are one thread although they are different record types in two languages.
3. Code keeps records together only if a room number links them. Added after live runs lumped unrelated records
   into one thread and marked an open health incident as resolved.
4. State is computed from the last record that changed the thread: open and started earlier = `still_open`;
   open and started on this shift = `new_tonight`; closed on this shift = `newly_resolved`; closed before =
   `resolved_earlier`. Routine records that never needed follow-up are listed in `noFollowUp`, not as items.
5. Priority of structured records comes from the event `type`; for prose it comes from the model's category
   plus the model's "urgent" flag and a few critical words (passport, flight, ambulance). Those words were chosen
   after seeing the sample data, so they are not evidence of how unseen data will behave.

## Grounding, and incomplete or contradictory input
- Source text is cut out by code, so every excerpt is verbatim.
- A structured `status` outranks the model: it cannot close an unresolved event by reading the description.
- A resolution needs a quote that really is in the record.
- Numbers in a summary must exist in the cited records.
- A second model call audits every summary and conflict note. Rejected ones are replaced by the quoted record
  or dropped. If the audit is unavailable, the response quotes records and says so.
- Records the model skips are still shown, verbatim.
- Code flags: relative departure dates, a timestamp out of sequence with its neighbouring ids, undated prose,
  reports the writer did not confirm, and text that tries to instruct the software. The model may add conflicts.
- Prompt injection: records are sent as JSON data; an instruction-like record gets a fixed sentence, cannot
  close anything, and cannot remove other records from the response.

This reduces invention; it does not prove there is none. The auditor is also a model, and translations from
other languages were not checked by a native speaker.

## Model choice
Gemini free tier, because I had no paid API credit. The plan was `gemini-3.8-flash` first. On the day it timed
out (up to 120 s) and `3.6-flash` returned 503, so the chain is `gemini-3.5-flash-lite`, then
`gemini-3.1-flash-lite`, with a second round if the first fails. On the free tier Google may use prompts and responses to improve its
products and human reviewers may read them, so it is acceptable for this public sample only.

## Where AI helped most, and one claim I checked
Most useful: going from the data to a list of traps (the Chinese safe entry, the no-show that changes twice,
the planted instruction) and writing tests alongside the code.

Checked claim: the first live run (commit `d7d0379`) summarised room 205 as "room found vacant and **bed
unmade**". The record in `data/night-logs.md` says "bed clearly **not slept in**". The number check could not
catch it. `ed3c3ed` added the audit pass, but that alone was not enough: on the server,
`node scripts/probe-verifier.ts gemini-3.1-flash-lite` printed `rejected: []`, so the auditor accepted the wrong
sentence. After `e58790c` (list the unsupported words before the verdict) both lite models printed
`rejected: [0]` and accepted the faithful sentence. That is one example, not a general proof.

## Verified, and how
- `npm test` (20 tests) and `npm run typecheck`. The tests cover the server and the page's text helpers, not the
  rendering of the page, which was checked by hand in a browser.
- Consistency on the deployed service at `68fc944`, four uncached runs each: 29 May 23/23 sources had the same
  priority and state; 30 May 27/33. The differences were supporting references, one passport item appearing
  twice in one run, and one line of chit-chat becoming `act` once.
- At `d2750e5`, four runs for 30 May: 29/31 sources had the same priority and state; both differences were one run
  missing an item for two records. Both mornings returned 200.
- An unseen request (`test/unseen-request.json`: other hotel, +07:00, Indonesian log, HTML, an instruction).
- Malformed JSON and an impossible date return 400; empty input returns the warning.
- In the browser: HTML in a record appears as text; a simulated 503 shows the error and Retry.
- Services came back after killing pm2 and restarting its systemd unit. A full reboot was not tested.

## Known limits
- A record written in Chinese may still reach the manager in Chinese: the writer model sometimes returns it
  untranslated, or drops a word such as "tomorrow" and the auditor rightly refuses the summary, so the record is
  quoted. The original is never lost, but it is slower to read.
- Linking needs a 3-digit room number. Without one, a later "fixed" record will not close the earlier issue; it
  stays open, which is the safer mistake.
- Prose nights are dated from `##` headings ("morning 28 May" or an ISO date). Other headings are flagged undated.
- Critical and uncertainty word lists cover only part of English, Chinese and Indonesian.
- When a model skips records, they appear verbatim as items, sometimes including chit-chat such as "Hi all".
- The 01:00 check-in to room 210, which earlier records show as occupied, is not flagged.
- Output varies between models. Cache and rate limit are in memory; pm2 runs as root; logs are not rotated and
  contain model summaries, which can include guest names.
- Free-tier quota or overload can make the service return 503.

## Hours 3 to 6
1. A labelled set of nights, including unseen languages, and an automatic score per model and prompt.
2. A paid model tier with a proper data agreement; audit claims with a stronger model than the writer.
3. Persist threads per hotel so identity and status do not depend on regrouping the whole week each time.
4. HTTPS, authentication, log rotation, a non-root service user, alerting on 503 rate and rejected claims.

## One surprise
The hardest failures were not invented facts but quiet merging and skipping: one model put unrelated rooms into
a single "resolved" thread, and left out a third of the records on another run. Both needed guards in code; prompt
wording did not fix them.
