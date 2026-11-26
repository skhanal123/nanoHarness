## claim

C28 — LLM lists directory and observes required entry in tool output

## context

Optional LLM CI checks navigation/list tooling on a tiny tree.

## failure means

No list call or model claims marker.js without list output showing it.

## success observable

Successful list tool result includes `marker.js`.

## not duplicate of

mock/list-dir (scripted turns).

## added because

Phase 5 — second read/locate variant via list.