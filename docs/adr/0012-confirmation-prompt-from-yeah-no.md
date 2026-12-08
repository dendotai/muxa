# 0012. The confirmation prompt comes from `@den-ai/yeah-no`

**Status:** Accepted

## Context

muxa asks yes-or-no questions with one key. On a non-Latin keyboard layout the Y key types another letter (`н` on Russian), and a terminal sends only that letter, never the key. ADR 0006 read the macOS layouts through `koffi`, a native module of about 3 MB whose install script Bun blocks, so every `bun add @den-ai/muxa` printed `Blocked 1 postinstall`, and the lookup worked on macOS only.

`@den-ai/yeah-no` maps a letter to the Latin letter of its key from tables generated from Unicode CLDR and xkeyboard-config layout data, with no native module and no install script, and ships a one-key y/n prompt built on it.

## Decision

Every muxa question calls `confirm` from `@den-ai/yeah-no`. muxa keeps no prompt code of its own. The package is a `devDependency` at one exact version, and the build bundles it into `dist/index.js`, so `@den-ai/muxa` has no runtime `dependencies`.

## Consequences

- **Positive:** the Y and N keys answer on every layout in yeah-no's tables, on macOS, Linux and Windows; no install script runs, and the first prompt does not wait for a native module to load.
- **Accepted trade-off:** muxa's prompt texts and behaviour are yeah-no's: a key that is not `y` or `n` prints `Press y or n.` and the question again; Ctrl-C sends `SIGINT`, so muxa ends with code 130 where it ended with code 1; a line typed over a pipe on a layout in the tables (`н`) answers.
- **Accepted trade-off:** a layout outside yeah-no's tables, or a variant of one (Russian phonetic), answers only to a Latin `y` or `n`, and its letters print the hint to switch to a Latin layout.
