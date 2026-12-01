# Limitations

Gaps muxa accepts, each with its reason. A fix deletes its entry.

## Docker Compose services

- A Compose tab shows no Compose colours, because muxa passes `--ansi never` to keep the log file plain.
- A Compose service with `condition: service_completed_successfully`, such as a migration, runs twice: once in its own tab, and once more when the services that need it start, because `docker compose up` starts the ended container again. The second run's output shows only in the log of a service that needs it. Several services that need it start that second run together, so it runs twice in all, not once per service.
- Change `.env` only after `muxa` stops its Compose services. A change while they run makes Compose re-create a dependency, and that dependency's process hangs.

## Format checks

- Nothing checks the format of the `.mdx` pages in `apps/docs/content/`, because Biome has no MDX handler yet. Biome tracks MDX support in [biomejs/biome#13137](https://github.com/biomejs/biome/issues/13137); a Biome release that handles `.mdx` closes the gap.
