# Contributing

Work is tracked in [GitHub issues](https://github.com/matthewfurr/home-turf/issues). For anything larger than a small fix, open an issue before writing code.

## Setting up

Follow [Developing](README.md#developing) in the README.

## Running tests

Run these from the repo root, inside the dev environment.

| Command                 | What it runs                                                       |
| ----------------------- | ------------------------------------------------------------------ |
| `tests`                 | Unit, integration and end-to-end tests (needs Postgres running)    |
| `pnpm test:unit`        | Unit tests                                                         |
| `pnpm test:integration` | Integration tests (needs Postgres running)                         |
| `pnpm test:e2e`         | End-to-end tests (needs Postgres running; downloads Chromium once) |
| `pnpm check`            | Type-check                                                         |
| `pnpm lint`             | Formatting and lint, also run before a commit                      |

`devenv up -d postgres` starts Postgres on its own, and `devenv processes down` stops it.

## Reference data

Every reference data entry cites its source with a title and a link. Write the text in your own words: nothing is copied from an extension service or any other source. To suggest an entry without writing code, use the data entry issue form.

## Pull requests

Keep each pull request to one change and name the issue it closes.
