# Deploy on a private Linux machine

[English README](../README.md#quick-start) · [简体中文](self-host.md)

Pick **one** deployment path and **one** way to connect AI. Use a non-root account. Run commands from the same repository root in both terminals. Keep the project on loopback or use a private SSH tunnel. The workspace has no public authentication layer.

## Prerequisites

Install Node.js 24.14+, pnpm 10.34.10 and, for AI, a [Codex CLI](https://developers.openai.com/codex/cli/) that supports `codex exec --ephemeral --ignore-user-config`. Install all dependencies, including the SDK used by the host bridge.

```sh
pnpm install --frozen-lockfile
```

Use PostgreSQL 17 for a native deployment, or Docker and Compose v2 for the containerized deployment. Do not share a database, volume, password file or socket between independent installations.

## Terminal 1

Start one bridge and keep it running. It listens on `.local/bridge/agent.sock`. Both modes use the Codex SDK and the host CLI. No API key goes into the browser or the image.

**Local login** supports planning, building, editing, built-in examples and in-app AI. Skip login if you already have a working session.

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API key** supports planning, building and editing. Get an [API key](https://platform.openai.com/api-keys), use a secret manager or owner-only file outside the checkout, and substitute the actual path below. Only the bridge needs access. Keep the key out of shell arguments, Git, `.env` and Docker builds.

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

The API key path uses [API billing](https://developers.openai.com/api/docs/quickstart) and requires access to a compatible model. You can set `CODEX_MODEL` on the bridge process to choose a model available to you. Prompts, plans and relevant source code may be sent to the provider. To switch modes, let active tasks finish, stop the old bridge, start the other one, then run the matching web command. The app never switches billing methods automatically.

## Native PostgreSQL

Use this section for source builds only. If you already have a dedicated PostgreSQL 17 database, give its application role permission to create tables in the public schema. Supply the connection details in **terminal 2**. Example settings for an existing installation follow. Replace the path and database settings as needed. Unset any inherited `PGPASSWORD` because it takes precedence over the password file.

```sh
unset PGPASSWORD
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=atoms PGDATABASE=atoms
export PG_PASSWORD_FILE=/run/secrets/atoms_db_password
```

**Starting from scratch?** Skip the exports above. In a fresh checkout with no existing database or Compose instance, use the PostgreSQL 17 command-line tools on your PATH. Use a normal Linux account other than `atoms` and an unused port 55432. The commands below [initialize a cluster](https://www.postgresql.org/docs/17/app-initdb.html) and create a separate application role. Run once with no inherited PG variables.

```sh
pnpm setup:local
initdb -D .local/pgdata --auth-local=peer --auth-host=scram-sha-256
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
psql -X -v ON_ERROR_STOP=1 -h "$PWD/.local" -p 55432 -d postgres <<'SQL'
\set dbpass `cat .local/pg-password`
CREATE ROLE atoms LOGIN PASSWORD :'dbpass';
CREATE DATABASE atoms OWNER atoms;
SQL
```

The native server uses the defaults in this case. Keep `.local/pgdata` and `.local/pg-password` private. Never replace that password on a running installation.

## Terminal 2 from source

After [preparing PostgreSQL](#native-postgresql), run `pnpm build`. The application creates its schema at startup. Leave the chosen process running.

| Authentication | Start the web server |
| --- | --- |
| Local Codex | `GENERATION_MODE=local pnpm start` |
| OpenAI API key | `GENERATION_MODE=service pnpm start` |

## Terminal 2 with Docker

The web container mounts only the bridge socket directory read-only for AI. Both published ports bind to 127.0.0.1. Use a unique project name and free ports in this checkout.

```sh
export COMPOSE_PROJECT_NAME=atoms-home
export ATOMS_UID="$(id -u)"
export ATOMS_GID="$(id -g)"
export PORT=5173 PG_LOCAL_PORT=55432
```

| Authentication | Build and start Web and PostgreSQL |
| --- | --- |
| Local Codex | `pnpm local:up` |
| OpenAI API key | `pnpm service:up` |

Each command checks the instance and ports, prepares a password for a new volume, builds the image and waits for the containers. Keep the project name, ports, database volume and `.local/pg-password` together. In this path, let the startup command prepare the database. Skip the native database instructions.

## Without AI

Skip the CLI and terminal 1 bridge. Install dependencies as above. For Docker, use the exports above, then run `pnpm workspace:up` and `node scripts/doctor.ts --basic`. For a native database, build the app and run `GENERATION_MODE=disabled pnpm start`. You can save drafts and reopen projects.

To try [editable examples](creator-walkthrough.en.md) without a login, use the **local** web command with the bridge stopped. The disconnected notice is expected. You can edit static text and save versions. Planning, generation and calls to AI inside apps need the bridge.

## Check and restart

Open the [workspace](http://127.0.0.1:5173/) and check [health](http://127.0.0.1:5173/api/health). For a connected bridge, expect `generation` to be `true` and `provider` to match your mode. For a more detailed check use the commands below. In a new shell, restore your original environment variables, including any custom port. The diagnostic command does not load `.env` or call a model.

| Deployment | Local login | API key |
| --- | --- | --- |
| Source | `node scripts/doctor.ts` | `node scripts/doctor.ts --service` |
| Docker | `node scripts/doctor.ts --compose` | `node scripts/doctor.ts --compose --service` |

Check the selected mode, bridge socket and port if the service is offline or incompatible. A passing check does not verify quota. First try saving a draft. When ready to use your own credits, choose **Preview plan** (先看方案).

**Source.** Finish pending tasks and stop the web process with Ctrl+C. Restart with the same settings. Only if you created the private cluster above, use [pg_ctl](https://www.postgresql.org/docs/17/app-pg-ctl.html) to stop and later restart that cluster from the same directory.

```sh
pg_ctl -D .local/pgdata stop
# Later
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
```

**Docker.** Restore the same exports. Check the container names and wait for saves and builds to finish before stopping. Omit `-f compose.local.yaml` in basic mode.

```sh
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml ps
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml stop
# Later
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml start
```

Restart the matching bridge if needed. Preserve the containers for routine pauses. If the database container is missing but a volume remains, the startup guard refuses to take it over. Keep the volume and password intact and consult [recovery instructions in Chinese](recovery.md).
