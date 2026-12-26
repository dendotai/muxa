---
status: accepted
---

# A module is a file or a directory with an `index.ts`, and files are named as TanStack's authors do

## Context and Problem Statement

`packages/muxa` groups its code into directory modules, but nothing placed code in the docs site or named a file, so each change judged the grouping and the names afresh, with judgements that drifted.

TypeScript has no access level between a file and the whole project: an `export` makes a name visible to every file and every test. A module's inside is guarded only by where its files sit and which paths an import may name.

The tempting shape, one small file per function in a shared directory, keeps each file short, but a reader cannot tell which exports are the subject's interface and which are its parts, and a test that imports a part pins it, so the part cannot change without the test.

For names, kebab-case everywhere looks simpler, and shadcn's tool writes it. No framework enforces a form, so the choice needs a rule.

## Considered Options

- **A file, or a directory whose `index.ts` is its interface, with TanStack's file names**
- **`@package` tags checked by Biome's `noPrivateImports`**: Biome follows a re-export to its source, so a function that `index.ts` re-exports cannot carry `@package`, and it stays importable past `index.ts` (#221).
- **A directory for every module, one of a single file included**: its `index.ts` re-exports a file that has nothing to hide.
- **An export on `index.ts` for a test**: a file that never ships widens the interface every caller sees.
- **The pattern of `packages/muxa` for the docs site too**: it fails every import into a directory, also into one that only groups files.
- **Kebab-case for every file, as shadcn does**: it leaves the convention of the framework's authors. A Mac that ignores capitals is no reason, because TypeScript reports an import with a wrong capital (TS1149).

## Decision Outcome

Chosen option: "A file, or a directory whose `index.ts` is its interface, with TanStack's file names", because an import path then shows what is an interface, and a framework's own convention wins by default, also where nothing enforces it.

The rules are in `CLAUDE.md`, "Code layout" and "File names". Their reasons:

- A directory with no `index.ts` only groups files, as shadcn documents one import path per component.
- In the components of tanstack.com nearly every file is PascalCase, every hook is camelCase, and most helpers are kebab-case. The app that TanStack's CLI creates has `Header.tsx` beside `lib/auth-client.ts`.
- `packages/muxa` has no components, so its files stay kebab-case.

### Consequences

- Good, because one rule says where code goes, and a module's parts change without a change to the callers or tests outside it.
- Good, because lint fails on a wrong name, an import cycle, and an import past a module's `index.ts`.
- Bad, because `biome.json` names each such directory of the docs site by hand, so a new one that is not named there is not checked.
- Bad, because lint does not see a component saved in `lib/`, or the name of a directory. A review does.
- Bad, because a rename that changes only capitals needs `git mv`.
