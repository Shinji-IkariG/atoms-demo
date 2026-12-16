# Deploy on a private Linux machine

[English README](../README.md#quick-start) · [简体中文](self-host.md)

For a quick trial, use the [prebuilt image](#image-install). To build from the repository, install the [prerequisites](#prerequisites), then choose [manual mode](#manual-workspace) or [connect AI](#ai-bridge). Use a non-root account and run commands from the same repository root. Keep the workspace on loopback or use a private SSH tunnel. It has no public authentication layer.

<a id="image-install"></a>

## Try the prebuilt image

**Linux and macOS**

Use Git, Bash 3.2+, local Docker Desktop or Docker Engine and Compose v2 supporting `up --wait`. Run as a non-root user with access to the local Docker socket. No Node.js, pnpm or model credentials are required. The first run needs network access.

```bash
git clone https://github.com/Shinji-IkariG/atoms-demo.git &&
cd atoms-demo &&
./scripts/try-image.sh
```

Already cloned the repository? Run the [launcher](../scripts/try-image.sh) from that directory. It uses [compose.image.yaml](../compose.image.yaml) to run Web and PostgreSQL 17. Only the web port is published, on loopback. Open the printed address, normally [127.0.0.1:15173](http://127.0.0.1:15173/).

The image runs in manual mode. Try one of three apps with sample data under **Try apps** (体验应用). To create a project without sample data, choose **空白副本（6）** (Blank copies) and pick one app. The first image release labels this button 全部示例. [Hands-on tutorial](creator-walkthrough.en.md#examples)

- To override the default port on first use, choose a free port, for example `PORT=25173 ./scripts/try-image.sh`. If the port is busy, follow the prompt to select another. The launcher never changes ports automatically. Pause with `./scripts/try-image.sh stop`. Resume with the same launch command and settings.
- If Docker is unreachable, check `docker context ls`, `DOCKER_CONTEXT` and `DOCKER_HOST`. Once you confirm the target is a local Unix socket, run `docker info` as the same non-root user.
- Manage the fixed `atoms-demo-image` project through the launcher in the original directory. It checks ownership and will stop if a different clone or an earlier manual Compose installation owns the resources. Keep the database volume and its original `.local/pg-password`. Keep the browser cookie that identifies your projects.
- Before changing ports, back up the database and password. Run `./scripts/try-image.sh down` to remove the containers and network while keeping the volume. Start with the new port and original tag. [Image guide](./dockerhub.md) · [Troubleshooting in Chinese](./try-image.md)

[Back up PostgreSQL and rehearse an isolated restore](image-recovery.en.md) before changing the image or moving the installation. For a Web image change, follow the [upgrade and rollback guide](image-upgrade.en.md) to check the versions and original volume.

The remaining sections cover a separate Linux source installation. Use a different checkout and database.

## Prerequisites

Install Node.js 24.14+, pnpm 10.34.10 and, for AI, a [Codex CLI](https://developers.openai.com/codex/cli/) that supports `codex exec --ephemeral --ignore-user-config`. Install all dependencies, including the SDK used by the host bridge.

```sh
pnpm install --frozen-lockfile
```

Use PostgreSQL 17 for a native deployment, or Docker and Compose v2 for the containerized deployment. Do not share a database, volume, password file or socket between independent installations.

<a id="ai-bridge"></a>

## Terminal 1

Start one bridge and keep it running. It listens on `.local/bridge/agent.sock`. Run the bridge and Web under the same non-root user. Keep the socket directory private (`0700`) and the socket at `0600`. Both modes use the Codex SDK and the host CLI. No API key goes into the browser or the image.

**Local login** (`local`) supports planning, building, editing and built-in examples. Temporary trials have in-app AI disabled. Projects that support in-app AI ask for confirmation before each content request. Skip login if you already have a working session.

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API key** (`service`) supports planning, building and editing without a ChatGPT login. Sample trials, the blank copy menu and in-app AI remain unavailable even with `ATOMS_TRIALS=1`. If the app needs to generate text from new input, choose local Codex login before building or revise the plan to use manual entry.

Get an [API key](https://platform.openai.com/api-keys), use a secret manager or owner-only file outside the checkout, and substitute the actual path below. Only the bridge needs access. Keep the key out of shell arguments, Git, `.env` and Docker builds.

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

The bridge reads its environment from the launching shell. It does not automatically load the repository's `.env`. If `OPENAI_API_KEY_FILE` specifies a path, the bridge reads that file at startup, trims surrounding whitespace and overrides any inherited `OPENAI_API_KEY`. An unreadable or empty file stops startup. The environment key is used only when no path is set.

The API key path uses [API billing](https://developers.openai.com/api/docs/quickstart) and requires access to a compatible model. You can set `CODEX_MODEL` on the bridge process to choose a model available to you. Prompts, plans and relevant source code may be sent to the provider. To switch modes, let active tasks finish, stop the old bridge, start the other one, then run the matching web command. The app never switches billing methods automatically.

## Native PostgreSQL

Use this section for source builds only. If you already have a dedicated PostgreSQL 17 database, give its application role permission to create tables in the public schema. Supply the connection details in **terminal 2**.

The native web process loads the repository's `.env` at startup. The connection pool uses a nonempty `PGPASSWORD` first. Otherwise it reads the file specified by `PG_PASSWORD_FILE`, defaulting to `.local/pg-password`. To use the file, check that `.env` does not set `PGPASSWORD` and unset any inherited value in your shell. Adapt these settings for an existing database.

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

The native server uses the defaults in this case. Keep `.local/pgdata` and `.local/pg-password` private. Editing the file alone leaves the database role password unchanged. During a planned rotation, pause traffic, update both the role password and the credential file, restart Web and check connectivity. Recover a lost file from a secure backup first.

## Terminal 2 from source

After [preparing PostgreSQL](#native-postgresql), run `pnpm build`. The application creates its schema at startup. Leave the chosen process running.

| Authentication | Start the web server |
| --- | --- |
| Local Codex | `GENERATION_MODE=local pnpm start` |
| OpenAI API key | `GENERATION_MODE=service pnpm start` |

## Terminal 2 with Docker

The web container mounts only the bridge socket directory read-only for AI. With AI enabled, the web and database ports bind to 127.0.0.1. Manual mode publishes only the web port. Use a unique project name and free ports in this checkout.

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

<a id="manual-workspace"></a>

## Without AI

For repository builds, [install dependencies](#prerequisites) and skip the CLI and terminal 1 bridge. Choose one path.

- **Docker**. Set the [container variables](#terminal-2-with-docker), then run `pnpm workspace:up`. The default configuration prepares PostgreSQL and enables manual trials.
- **Native PostgreSQL**. [Prepare the database](#native-postgresql), run `pnpm build`, then `GENERATION_MODE=disabled ATOMS_TRIALS=1 pnpm start`. With `GENERATION_MODE=disabled` and `ATOMS_TRIALS` unset, you can still save prompts as drafts but the home page has no examples.

Run `node scripts/doctor.ts --basic` to check the basic service. Also check [health](http://127.0.0.1:5173/api/health) on your actual port. For manual trials it should include `provider: "disabled"`, `generation: false` and `trials: true`. **Save draft** (存为草稿) saves only the prompt. Open a trial card and choose **Requirements and plan** (需求与方案) to see the original prompt. To keep the results, save your records in the app, then choose **Save as project** (保存为项目) → **Create and open** (创建并打开). [Practice editing, saving and checking](creator-walkthrough.en.md#manual-edit)

## Check and restart

For a build from source, open the [workspace](http://127.0.0.1:5173/) and check [health](http://127.0.0.1:5173/api/health). When the bridge is ready, expect `generation: true` and `availability: "ready"`. The `provider` field should be `local` for Codex login or `service` for an API key. For a more detailed check use the commands below. In a new shell, restore your original environment variables, including any custom port. The diagnostic command does not load `.env` or call a model.

| Deployment | Local login | API key |
| --- | --- | --- |
| Source | `node scripts/doctor.ts` | `node scripts/doctor.ts --service` |
| Docker | `node scripts/doctor.ts --compose` | `node scripts/doctor.ts --compose --service` |

Check the selected mode, bridge socket and port if the service is offline or incompatible. A passing check verifies connectivity only. Model access and quota remain untested. First try saving a draft. When ready to use your own credits, choose **Preview plan** (先看方案).

- In API key mode, if `availability` shows `login`, check the `OPENAI_API_KEY_FILE` path, read permissions and API key authorization. You do not need `codex login`. Before rotating the key, pause submissions and wait for active jobs to finish. Stop the bridge with Ctrl+C in terminal 1. Update the private file, export the new path if it changed, then rerun `BRIDGE_AUTH=service pnpm agent`. Restarting Web alone leaves the bridge on the old key.
- For `limit`, check usage and rate limits for the selected mode. The bridge retains an authentication or rate-limit warning for up to 60 seconds. Returning to `ready` does not verify quota or retry the job. Retry manually after addressing the cause.

**Source.** Finish pending tasks and stop the web process with Ctrl+C. Restart with the same settings. Only if you created the private cluster above, use [pg_ctl](https://www.postgresql.org/docs/17/app-pg-ctl.html) to stop and later restart that cluster from the same directory.

```sh
pg_ctl -D .local/pgdata stop
# Later
pg_ctl -D .local/pgdata -l .local/pg.log -o "-h 127.0.0.1 -p 55432 -k '$PWD/.local'" start
```

**Docker.** Restore the same exports. Check the container names and wait for saves and builds to finish before stopping. Omit `-f compose.local.yaml` for instances started with `pnpm workspace:up`.

```sh
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml ps
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml stop
# Later
docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.local.yaml start
```

Restart the matching bridge if needed. Preserve the containers for routine pauses. If the database container is missing but a volume remains, the startup guard refuses to take it over. Keep the volume and password intact and consult [operations](operations.md) and [recovery](recovery.md) in Chinese.

[Walkthrough](creator-walkthrough.en.md) · [Acceptance checks in Chinese](intent-acceptance.md)
