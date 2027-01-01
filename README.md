# Home Turf

Self-hosted web app for looking after your yard: square foot garden beds, lawn care, and plant and tree maintenance.

Early days: the app is still being built, so there is not much to see yet.

## Self-hosting

You need [Docker](https://docs.docker.com/get-docker/) with Compose v2, and git. It runs on amd64 and arm64, and everything it needs is free.

```bash
git clone https://github.com/matthewfurr/home-turf.git
cd home-turf
cp .env.example .env   # then set POSTGRES_PASSWORD and BETTER_AUTH_SECRET
docker compose up -d --build --wait
curl -fsS http://localhost:3000/healthz
```

`.env` says how to make each secret. The last command prints `{"ok":true}`. A variable set in your shell wins over the same one in `.env`, so in a developer checkout run `docker compose` outside the devenv environment.

Then open <http://localhost:3000> and create the first account, which is the owner's, and set up your yard. To use it from another machine, set `ORIGIN` in `.env` to the address you type there (for example `http://192.168.1.20:3000`) and run `docker compose up -d` again. The app refuses form posts from any other address. Over plain HTTP, passwords cross your network unencrypted, so use HTTPS for anything beyond a network you trust.

### Behind a reverse proxy

Serve it over HTTPS and set these in `.env`, then run `docker compose up -d`:

```bash
ORIGIN="https://yard.example.com"   # the public address
ADDRESS_HEADER="X-Forwarded-For"    # the header your proxy puts the visitor's address in
XFF_DEPTH="1"                       # how many proxies are in front of the app
```

Sign-in attempts are limited per visitor address. Without `ADDRESS_HEADER`, every visitor appears to have the proxy's address, so one person can use up everyone's attempts. The limit is kept in memory and resets when the app restarts.

With `ADDRESS_HEADER` set, the app believes that header, so let visitors reach it only through the proxy. If the proxy runs on the same machine, change the app's port in `compose.yaml` to `'127.0.0.1:${PORT:-3000}:3000'`. Otherwise block the port with a firewall.

### Upgrading

Back up first, then:

```bash
git pull
docker compose up -d --build --wait
```

Database changes are applied when the app starts. A new major version of Postgres cannot read the old one's data: if an upgrade changes the `postgres:` line in `compose.yaml`, back up before pulling, remove the old database volume (`docker compose down -v`, which deletes the data) and restore into the new one.

### Backup and restore

Everything is in the database. `.env` is not, so keep a copy of it somewhere safe as well. To back up:

```bash
docker compose exec -T db pg_dump -U postgres home_turf > home-turf-backup.sql
```

To restore, which **replaces everything in the database** with the backup:

```bash
docker compose up -d --wait db
docker compose stop app
docker compose exec -T db dropdb -U postgres --force home_turf
docker compose exec -T db createdb -U postgres home_turf
docker compose exec -T db psql -U postgres -d home_turf -q -v ON_ERROR_STOP=1 < home-turf-backup.sql
docker compose up -d --wait
```

The backup holds password hashes and your yard's location, so store it privately.

### Resetting a password

```bash
docker compose exec app node build/cli.js reset-password you@example.com
```

It prints a new password and signs that account out everywhere. If you are recovering a compromised account, also review and revoke API keys in Settings: a password reset does not revoke them.

### API

Make keys in Settings → API keys. The API is described at `/api/v1/openapi.json`. Requests that change something must send `Content-Type: application/json`, even with an empty body (with Home Assistant's `rest_command`, set `content_type: 'application/json'`).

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
