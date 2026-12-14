# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.

## File structure

Single-context repo: one glossary and one ADR directory.

```text
/
├── GLOSSARY.md        ← every term of the repo
└── docs/
    └── adr/
        ├── README.md, 0000-template.md
        └── NNNN-*.md  ← the ADRs, directly in the directory
```

- A new term goes to `GLOSSARY.md`, in its existing format.
- A new ADR follows [docs/adr/README.md](../adr/README.md).

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR 0003 (positional command grammar), but worth reopening because…_
