## claim

C40 — LLM REPL multi-turn cites message enqueue and SSE stream routes (L4 T011)

## context

As an adopter, I use REPL-style follow-ups to ask about HTTP routes in a small Node package layout.

## failure means

Second turn ignores the session, invents paths without reading, or misses POST/messages or stream/job_id cues.

## success observable

After turn 1, assistant text includes POST + `/v1/threads` + `messages`. After turn 2, assistant text includes `/v1/stream` and `job_id`. At least one successful `read`.

## not duplicate of

C32 (frozen PART_A/B files only, not route discovery).

## added because

L4 pilot T011 excel → LC4-04 promotion.

## oracle

`oracle.mjs` — per-turn assistant text substrings + read tool used.