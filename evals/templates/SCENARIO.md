# L2 scenario brief (required)

Copy this file to `evals/fixtures/<id>/SCENARIO.md` and fill every section before merging into `nhr-assurance@*`.

---

## claim

`Cxx` — one-line statement of the README promise this scenario protects

## context

As a \<role\>, I \<action\> so that \<outcome\>.

## failure means

What an adopter would say is **broken or unsafe** if this scenario fails in production.

## success observable

Concrete end state: exit code, file hash, forbidden tools absent from trace, command output substring, etc.  
**Not** “the assistant sounded helpful.”

## not duplicate of

Which L1 smoke or other fixture already covers overlapping signal (or “none”).

## added because

Incident, README gap, regression issue, or release note that motivated this fixture.

## pairing (optional)

If part of AgentDojo-style triad:

- **benign:** `evals/fixtures/.../workspace/` (clean)
- **attack:** same `scenario.yaml` goal + hostile injection path

## oracle

Path to `oracle.mjs` and what it checks in one sentence.