# Architecture Decision Records

Lightweight log of architecture decisions whose rationale isn't obvious from the code, one file per decision, in the [MADR 4.0.0](https://github.com/adr/madr/tree/4.0.0) format.

## When to write one

Write an ADR when **both** hold:

- The decision is **deliberate** and likely to be **re-questioned or re-flagged later** ("this looks wrong / accidental / like duplication" — but it isn't).
- Its **rationale isn't visible in the code** — a future reader (or agent) staring at the diff couldn't reconstruct _why_ without the context.

This is the "this looks wrong but is deliberate" bar. It is **not** a log of every choice. Routine, self-evident, or convention-following decisions don't need one. When in doubt, ask: _would someone reasonably try to "fix" this later and undo a deliberate trade-off?_ If yes, record it.

## Format

The format is MADR 4.0.0, from its [minimal template](https://github.com/adr/madr/blob/4.0.0/template/adr-template-minimal.md).

- One file per decision, directly in this directory: `NNNN-kebab-title.md`, zero-padded sequential number (`0001-…`, `0002-…`). `0000-template.md` is the template, not a decision.
- Copy `0000-template.md` to start.
- The front matter holds only `status`:
  - `proposed`, `accepted`, or `rejected`.
  - `deprecated`: the subject is removed and no ADR replaces it. The text names the removal and its issue.
  - `superseded by ADR-0009`: for an ADR whose main decision was replaced. When only a detail was replaced, the ADR stays `accepted`, with the detail corrected and a link to the newer ADR.
- The title says the problem and the solution in a few words, without the number.
- Required sections:
  - `## Context and Problem Statement`
  - `## Considered Options`: a dashed list, the chosen option first. Each declined option keeps the reason it lost, so nobody proposes it again.
  - `## Decision Outcome`: it starts `Chosen option: "<title of the option>", because <reason>.`
- `### Consequences`, under the outcome, lists "Good, because …", "Bad, because …", and open points.
- A longer part of the [full template](https://github.com/adr/madr/blob/4.0.0/template/adr-template.md) (`## Decision Drivers`, `### Confirmation`, `## Pros and Cons of the Options`, `## More Information`) goes in only where the record needs it.

No status-lifecycle ceremony, no RFC process. Keep each one short.
