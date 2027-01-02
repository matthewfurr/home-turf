# Home Turf

[![CI](https://github.com/matthewfurr/home-turf/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/matthewfurr/home-turf/actions/workflows/ci.yml)

Self-hosted web app for looking after your yard. The foundation is built; today it has:

- A yard profile: location, USDA hardiness zone and average frost dates.
- Events, such as a bloom or a frost date, and tasks. A task can follow an event, and moves when the event does.
- This Week, which lists what is due and coming up, and a Calendar.
- The daily soil temperature at your location. It comes from Open-Meteo, or from Agromonitoring once the owner sets an Agromonitoring key in Settings → Yard. The key is used only to read that soil temperature. It is stored in the database, so it is also in every backup.
- Accounts for your household by invite link, and an API for your own scripts and tools.

Coming next, in this order: lawn care, then plants and trees, then square foot garden beds.

See [Self-hosting](#self-hosting) to run it and [Developing](#developing) to work on it.

![The This Week screen: tasks due now, one of them overdue, beside cards for the events happening around now](docs/images/this-week.png)

## Self-hosting

You need [Docker](https://docs.docker.com/get-docker/) Engine 25 or later with Docker Compose 2.20.2 or later, and git. It runs on amd64 and arm64, and everything it needs is free.

These steps build the image from the code. Once a release exists, its image will be at `ghcr.io/matthewfurr/home-turf`.

Get the code and make your settings file:

```bash
git clone https://github.com/matthewfurr/home-turf.git
cd home-turf
cp .env.example .env
```

Set `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET` in `.env`, which says how to make each. Then, before you start it:

- **The first person to open the app creates the owner account.** Open it and create yours straight after the first start.
- **On a server reachable from the internet**, set `BIND_ADDRESS=127.0.0.1` in `.env` and put an HTTPS reverse proxy on the same host in front (below). Create the owner account as soon as the proxy is up.
- A host firewall such as ufw does not filter ports that Docker publishes. Binding to `127.0.0.1` is how you close the port, on Docker Engine 28.3.3 or later (see [Behind a reverse proxy](#behind-a-reverse-proxy)).
- With the default `BIND_ADDRESS` (`0.0.0.0`), the app is published on IPv4 only.

```bash
docker compose up -d --build --wait
curl -fsS http://localhost:3000/healthz
```

The last command prints `{"ok":true}`. A variable set in your shell wins over the same one in `.env`, so in a developer checkout run `docker compose` outside the devenv environment.

Then open <http://localhost:3000>, create the owner account and set up your yard. To use it from another machine on a network you trust, set `ORIGIN` in `.env` to the address you type there (for example `http://192.168.1.20:3000`) and run `docker compose up -d --wait` again. The app refuses form posts from any other address. Over plain HTTP, passwords cross the network unencrypted, so use HTTPS anywhere else.

### Behind a reverse proxy

Serve it over HTTPS and set these in `.env`, then run `docker compose up -d --wait`:

```bash
ORIGIN="https://yard.example.com"
BIND_ADDRESS="127.0.0.1"
ADDRESS_HEADER="X-Forwarded-For"
XFF_DEPTH="1"
```

Use Docker Engine 28.3.3 or later to rely on the `127.0.0.1` binding. On older versions, other machines on the same network segment may still reach the port.

`ORIGIN` is the public address, `ADDRESS_HEADER` is the header your proxy puts the visitor's address in, and `XFF_DEPTH` is how many proxies are in front of the app.

Sign-in attempts are limited per visitor address. Without `ADDRESS_HEADER`, every visitor appears to have the proxy's address, so one person can use up everyone's attempts. The limit is kept in memory and resets when the app restarts.

Set `ADDRESS_HEADER` and `XFF_DEPTH` only when the app can be reached through the proxy and no other way. Otherwise a visitor can forge the header and get past the limit.

### Upgrading

Back up first (below), then:

```bash
git pull
docker compose pull db
docker compose build --pull
docker compose up -d --wait
```

The two pulls fetch newer base images, which is how security fixes to them reach you. Database changes are applied when the app starts.

#### A new major version of Postgres

A new major version cannot read the old one's data. If an upgrade changes the `postgres:` line in `compose.yaml`, do this in this order:

1. Back up with the commands below, while the old version is still running.
2. Check the file: this prints one line ending in `database dump complete`.

   ```bash
   grep '^-- PostgreSQL database dump complete' "$f"
   ```

3. **Only after that check**, remove the containers and the database volume. This deletes the data:

   ```bash
   docker compose down -v
   ```

4. Get the new version and start the database alone:

   ```bash
   git pull
   docker compose pull db
   docker compose build --pull
   docker compose up -d --wait db
   ```

5. Restore the backup with the commands below.

### Backup and restore

Everything is in the database. `.env` is not, so keep a copy of it somewhere safe as well. To back up, into a folder in your home directory, under a new name each time:

```bash
mkdir -p ~/home-turf-backups && chmod 700 ~/home-turf-backups
f=~/home-turf-backups/home-turf-$(date +%Y%m%d-%H%M%S).sql
docker compose exec -T db pg_dump -U postgres home_turf > "$f.part" &&
  mv "$f.part" "$f" &&
  echo "Backed up to $f"
```

If it does not print `Backed up to`, there is no new backup. The file holds password hashes and your yard's location, so store it privately.

**Restoring replaces everything in the database** with what is in the backup. Set the first line to the file you want, then paste the rest:

```bash
f=~/home-turf-backups/home-turf-YYYYMMDD-HHMMSS.sql
test -s "$f" &&
  grep -q '^-- PostgreSQL database dump complete' "$f" &&
  docker compose up -d --wait db &&
  docker compose exec -T db dropdb -U postgres --if-exists --force home_turf_restore &&
  docker compose exec -T db createdb -U postgres home_turf_restore &&
  docker compose exec -T db psql -U postgres -d home_turf_restore -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction < "$f" &&
  docker compose stop app &&
  docker compose exec -T db dropdb -U postgres --if-exists --force home_turf &&
  docker compose exec -T db psql -U postgres -c 'alter database home_turf_restore rename to home_turf' &&
  docker compose up -d --wait &&
  echo "Restored from $f"
```

The backup is loaded into a second database first, and your data is replaced only if all of it loads. If it does not print `Restored from`, the restore did not finish. Two of the checks stop it without printing anything:

- `test -s` stops if the file named in the first line does not exist or is empty.
- `grep` stops if the file lacks the line that ends a complete dump, which means it was cut off or is not a backup made as above.

Any other stop prints an error. **If the restore did not finish, fix the cause and run the whole block again before you start the app.**

### Resetting a password

```bash
docker compose exec app node build/cli.js reset-password you@example.com
```

It prints a new password and signs that account out everywhere. If you are recovering a compromised account, also review and revoke API keys in Settings: a password reset does not revoke them.

### API

Make keys in Settings → API keys. The API is described at `/api/v1/openapi.json`. Requests that change something must send `Content-Type: application/json`, even with an empty body (with Home Assistant's `rest_command`, set `content_type: 'application/json'`). The API also covers programs and their steps and items, each season's run with its lines and the choices to keep an item against a rule, and daily rainfall. A program is made by its module, not through the API.

## Developing

Install [nix](https://nixos.org/download/), [devenv](https://devenv.sh/getting-started/) and [direnv](https://direnv.net/) (with its [shell hook](https://direnv.net/docs/hook.html)). Then, in the repo:

```bash
direnv allow   # loads Node, pnpm and the environment, and installs dependencies
devenv up      # starts Postgres (port 5433) and the dev server
```

The app is at <http://localhost:5173>.

On every pull request and push to `main`, CI type-checks, lints, validates the data files, runs the unit, integration and end-to-end tests, and builds the app and the Docker image.

| Script                  | What it does                                                        |
| ----------------------- | ------------------------------------------------------------------- |
| `dev`                   | Run the dev server on its own                                       |
| `tests`                 | Run unit, integration and end-to-end tests (needs Postgres running) |
| `lint`                  | Check formatting and lint                                           |
| `db-migrate`            | Apply database migrations                                           |
| `data-validate`         | Validate the data files                                             |
| `pnpm check`            | Type-check                                                          |
| `pnpm format`           | Format the code                                                     |
| `pnpm test:unit`        | Unit tests                                                          |
| `pnpm test:integration` | Integration tests (needs Postgres running)                          |
| `pnpm test:e2e`         | End-to-end tests (needs Postgres running; downloads Chromium once)  |

### Releases

Pushing a `v*` tag runs everything CI runs on that commit and, only if it all passes, publishes the image to `ghcr.io/matthewfurr/home-turf`. `latest` follows the most recently published tag that is not a pre-release, so publish patches for older release lines with care.

## Licence

Home Turf is licensed under the [GNU General Public License, version 3](LICENSE) only.

The zone map's data, `static/geo/phz-2023.topo.json`, is **not** covered by that licence. It is the property of Oregon State University (PRISM Group) and is used under their terms. It has been simplified and is not the official USDA Plant Hardiness Zone Map. See [static/geo/NOTICE.md](static/geo/NOTICE.md) for the source and the terms. The image includes this file too.
