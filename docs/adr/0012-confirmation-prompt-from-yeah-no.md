---
status: accepted
---

# The confirmation prompt comes from `@den-ai/yeah-no`

## Context and Problem Statement

muxa asks yes-or-no questions with one key. On a non-Latin keyboard layout the Y key types another letter (`н` on Russian), and a terminal sends only that letter, never the key. [ADR 0006](0006-keyboard-layout-lookup-through-koffi.md) read the macOS layouts through `koffi`, a native module.

`@den-ai/yeah-no` maps a letter to the Latin letter of its key from tables generated from Unicode CLDR and xkeyboard-config layout data, with no native module and no install script, and ships a one-key y/n prompt built on it.

## Considered Options

- **`confirm` from `@den-ai/yeah-no`, bundled into the build**
- **`koffi`, as in ADR 0006**: a native module of about 3 MB whose install script Bun blocks, so every `bun add @den-ai/muxa` prints `Blocked 1 postinstall`, and the lookup works on macOS only.
- **Only yeah-no's `latinLetter` lookup, inside muxa's own prompt loop**: muxa keeps prompt code of its own, which `confirm` replaces (#130).
- **A letter table written by hand in muxa**: easy to get wrong, as muxa's own table was (ADR 0006).
- **yeah-no as a runtime dependency, not bundled**: one more runtime dependency for each install (#130).

## Decision Outcome

Chosen option: "`confirm` from `@den-ai/yeah-no`, bundled into the build", because the Y and N keys then answer on every layout in yeah-no's tables, on macOS, Linux and Windows, with no native module.

Every muxa question calls `confirm` from `@den-ai/yeah-no`. muxa keeps no prompt code of its own. The package is a `devDependency` at one exact version, and the build bundles it into `dist/index.js`, so it adds no runtime dependency to `@den-ai/muxa`.

### Consequences

- Good, because no install script runs, and the first prompt does not wait for a native module to load.
- Bad, because muxa's prompt texts and behaviour are yeah-no's: a key that is not `y` or `n` prints `Press y or n.` and the question again; Ctrl-C sends `SIGINT`, so muxa ends with code 130, where the prompt of ADR 0006 ended with code 1; a line typed over a pipe on a layout in the tables (`н`) answers.
- Bad, because a layout outside yeah-no's tables, or a variant of one (Russian phonetic), answers only to a Latin `y` or `n`, and its letters print the hint to switch to a Latin layout.
