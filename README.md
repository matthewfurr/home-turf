# Home Turf

Self-hosted web app for looking after your yard: square foot garden beds, lawn care, and plant and tree maintenance.

Early days: the app is still being built, so there is not much to see yet.

## Developing

Install [nix](https://nixos.org/download/), [devenv](https://devenv.sh/getting-started/) and [direnv](https://direnv.net/) (with its [shell hook](https://direnv.net/docs/hook.html)). Then, in the repo:

```bash
direnv allow   # loads Node, pnpm and the environment, and installs dependencies
devenv up      # starts Postgres (port 5433) and the dev server
```

The app is at <http://localhost:5173>.

| Script                  | What it does                               |
| ----------------------- | ------------------------------------------ |
| `dev`                   | Run the dev server on its own              |
| `tests`                 | Run unit, integration and end-to-end tests |
| `lint`                  | Check formatting and lint                  |
| `db-migrate`            | Apply database migrations                  |
| `data-validate`         | Validate the data files                    |
| `pnpm check`            | Type-check                                 |
| `pnpm format`           | Format the code                            |
| `pnpm test:unit`        | Unit tests                                 |
| `pnpm test:integration` | Integration tests (needs Postgres running) |
| `pnpm test:e2e`         | End-to-end tests (downloads Chromium once) |
