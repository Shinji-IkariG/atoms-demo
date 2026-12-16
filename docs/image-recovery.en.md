# Backup and recovery rehearsal for prebuilt images

[简体中文](image-recovery.md) · [Image installation](self-host.en.md#image-install)

**For a backup, complete sections 1–2. To verify recovery, complete sections 1–6.** Keep the original services running with writes paused. Restore into a separate new volume. To change the Web image, see the [upgrade and rollback guide](image-upgrade.en.md).

Use this guide for the local `atoms-demo-image` project installed by `scripts/try-image.sh`. The launcher defaults to `http://127.0.0.1:15173`. When used directly, `compose.image.yaml` defaults to host port 5173. Web always listens on container port 5173. Source installations use a different `compose.yaml` and volume. These checks require the launcher's directory labels. Stop on ownership mismatches, including installations created manually.

**Choose a reference project before the backup.** On a dedicated test installation, save two records in the ceramic cup example (陶杯验收簿), manually save a style change as v2 and wait for verification. On a live installation, use an existing project and note its version, records, styling and saved report. Avoid writing test data or regenerating the app.

**Protect access first.** Keep your browser profile, site data and the anonymous session cookie `atoms_workspace`. Never clear, copy or display that cookie. The database stores a hash of the session identifier. Restoring it cannot recover a lost or expired browser session. Separately back up the original `.local/pg-password` using encrypted storage, preserving its owner and mode 0600. If the password file for an existing volume goes missing, recover the original from a secure backup. Never regenerate it.

Restore only to a separate new volume. Leave the original services running, pause submissions and wait for writes to finish. Open a dedicated Bash shell as the original non-root user in the original installation directory. Use a local Docker engine, Compose v2 supporting `up --wait`, OpenSSL and curl. Keep HOME on private encrypted storage outside the checkout, with room for the full archive and working directory. Avoid shell tracing or printing environment variables. Run each block in order and stop on any error or unexpected result. Keep the Docker context, images and other projects unchanged throughout.

**Open the rehearsal shell first.** Run this line on its own from Bash or zsh in the original directory. Wait for the `atoms-image>` prompt. Line editing is off in this shell. Adjust ports or tags before pasting. Paste one complete block at a time and wait for the same prompt to return. If you see `Skipped.`, check the step order and prompt. A failed check ends only this child Bash. If the prompt disappears, stop and review the failure. A block pasted into the parent shell is skipped. When finished, press Ctrl+D only at the rehearsal prompt.

```bash
ATOMS_IMAGE_PARENT=$$ ATOMS_IMAGE_STEP=0 HISTFILE=/dev/null PS1='atoms-image> ' bash --noprofile --norc --noediting +H -i || printf '%s\n' 'Image session stopped.' >&2
```

## 1. Identify the original installation

Verify the port, image IDs, directory and exclusive database volume attachment. Record the original revision, tag and image IDs. Retain both images.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 0 ]]; then
set -euo pipefail
umask 077
cd -P .
test "$EUID" -ne 0
test -x scripts/try-image.sh
test -f compose.image.yaml
for key in "${!COMPOSE_@}"; do unset "$key"; done
unset DOCKER_DEFAULT_PLATFORM
export COMPOSE_DISABLE_ENV_FILE=1
endpoint=$(docker context inspect --format '{{(index .Endpoints "docker").Host}}')
[[ $endpoint == unix://* && ${DOCKER_HOST:-unix://} == unix://* ]] || exit 1
source_project=atoms-demo-image
source_dir=$PWD
check_file() {
  local f=$1 mode
  [[ -f $f && ! -L $f && -O $f && -s $f ]] || return 1
  mode=$(stat -c '%a:%h' "$f" 2>/dev/null || stat -f '%Lp:%l' "$f")
  test "$mode" = 600:1
}
check_file .local/pg-password
service_id() {
  local p=$1 dir=$2 service=$3 id
  id=$(docker ps -aq --no-trunc --filter "label=com.docker.compose.project=$p" \
    --filter "label=com.docker.compose.service=$service") || return 1
  [[ $id =~ ^[0-9a-f]{64}$ ]] || return 1
  test "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")" = "$dir" || return 1
  test "$(docker inspect -f '{{index .Config.Labels "io.atoms-demo.try-root"}}' "$id")" = "$dir" || return 1
  test "$(docker inspect -f '{{.State.Health.Status}}' "$id")" = healthy || return 1
  printf '%s\n' "$id"
}
check_volume() {
  local p=$1 dir=$2 db=$3 vol=${1}_image_db_data
  test "$(docker volume inspect -f '{{index .Labels "com.docker.compose.project"}}' "$vol")" = "$p"
  test "$(docker volume inspect -f '{{index .Labels "com.docker.compose.volume"}}' "$vol")" = image_db_data
  test "$(docker volume inspect -f '{{index .Labels "io.atoms-demo.try-root"}}' "$vol")" = "$dir"
  test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$db")" = "$vol"
  test "$(docker ps -aq --no-trunc --filter "volume=$vol")" = "$db"
}
src_db=$(service_id "$source_project" "$source_dir" db)
src_web=$(service_id "$source_project" "$source_dir" web)
check_volume "$source_project" "$source_dir" "$src_db"
web_ref=$(docker inspect -f '{{.Config.Image}}' "$src_web")
[[ $web_ref =~ ^ikarishinji/atoms-demo:(latest|sha-[0-9a-f]{12})$ ]] || exit 1
web_id=$(docker inspect -f '{{.Image}}' "$src_web")
db_id=$(docker inspect -f '{{.Image}}' "$src_db")
docker port "$src_web" 5173/tcp
printf 'Web %s %s\nDB %s\n' "$web_ref" "$web_id" "$db_id"
ATOMS_IMAGE_STEP=1
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 2. Take a read-only backup

Use the container's local socket to check the role, database, database owner and PostgreSQL major version. Counts cover projects, versions, jobs, application data rows, content requests and versions with verification reports, in that order. One `app_data` row can hold many business records for a project.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 1 ]]; then
sql() {
  docker exec "$1" psql -X -Aqt -w -U atoms -d atoms -v ON_ERROR_STOP=1 -c "$2"
}
identity="SELECT current_user, current_database(), pg_get_userbyid(datdba),
 current_setting('server_version_num')::int/10000
 FROM pg_database WHERE datname=current_database();"
counts='SELECT (SELECT count(*) FROM public.projects),
 (SELECT count(*) FROM public.versions), (SELECT count(*) FROM public.jobs),
 (SELECT count(*) FROM public.app_data), (SELECT count(*) FROM public.content_requests),
 (SELECT count(*) FROM public.versions WHERE verification IS NOT NULL);'
test "$(sql "$src_db" "$identity")" = 'atoms|atoms|atoms|17'
backup=$(mktemp -d "$HOME/atoms-backup.XXXXXXXX")
printf 'Backup %s\n' "$backup"
sql "$src_db" "$counts" > "$backup/counts.txt"
cat "$backup/counts.txt"
docker exec "$src_db" pg_dump -w -U atoms -d atoms -Fc > "$backup/atoms.dump.part"
test -s "$backup/atoms.dump.part"
docker exec -i "$src_db" pg_restore --list < "$backup/atoms.dump.part" > /dev/null
mv "$backup/atoms.dump.part" "$backup/atoms.dump"
openssl dgst -sha256 -binary < "$backup/atoms.dump" > "$backup/atoms.sha256"
ATOMS_IMAGE_STEP=2
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

Copy the entire backup directory to separate encrypted storage and verify the copy. The archive contains project content and application data. Never upload or commit it. It excludes cluster roles, password files, browser cookies and images. Listing the archive and comparing digests only checks readability and byte integrity. Restore only archives you trust.

## 3. Start only the isolated empty database

Make sure rehearsal port 25174 is free or choose another unused port distinct from the original. The new project gets its own directory, volume and password. If either original tag now resolves to a different image, retrieve the matching versions in an isolated environment. Leave the existing installation untouched. Do not run the fixed-project launcher in the rehearsal directory.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 2 ]]; then
export PORT=25174
export ATOMS_IMAGE_TAG="${web_ref##*:}"
ATOMS_UID=$(id -u)
ATOMS_GID=$(id -g)
export ATOMS_UID ATOMS_GID
test "$(docker image inspect -f '{{.Id}}' "$web_ref")" = "$web_id"
test "$(docker image inspect -f '{{.Id}}' postgres:17-alpine)" = "$db_id"
nonce=$(openssl rand -hex 8)
[[ $nonce =~ ^[a-f0-9]{16}$ ]] || exit 1
trial=atoms-restore-$nonce
test "$trial" != "$source_project"
work=$(mktemp -d "$HOME/atoms-restore.XXXXXXXX")
work=$(cd -P "$work" && pwd -P)
printf 'Rehearsal %s %s\n' "$trial" "$work"
filter=label=com.docker.compose.project=$trial
empty() {
  local found
  found=$("$@") || return 1
  test -z "$found"
}
empty docker ps -aq --filter "$filter"
empty docker ps -aq --filter "name=^/$trial[-_](web|db)[-_]1$"
empty docker volume ls -q --filter "$filter"
empty docker volume ls -q --filter "name=^${trial}_image_db_data$"
empty docker network ls -q --filter "$filter"
empty docker network ls -q --filter "name=^${trial}_private$"
mkdir "$work/.local"
openssl rand -hex 32 | tr -d '\n' > "$work/.local/pg-password"
check_file "$work/.local/pg-password"
cp compose.image.yaml "$work/"
export TRIAL_ROOT="$work"
cat > "$work/owner.yaml" <<'YAML'
volumes:
  image_db_data:
    labels: &owner
      io.atoms-demo.try-root: "${TRIAL_ROOT:?}"
networks:
  private:
    labels: *owner
services:
  db:
    labels: *owner
  web:
    labels: *owner
YAML
rehearse() {
  docker compose --project-directory "$work" --env-file /dev/null -p "$trial" \
    -f "$work/compose.image.yaml" -f "$work/owner.yaml" "$@"
}
start() {
  rehearse up -d --no-build --pull never --wait --wait-timeout 100 "$@"
}
start db
dst_db=$(service_id "$trial" "$work" db)
test "$src_db" != "$dst_db"
test "$(docker inspect -f '{{.Image}}' "$dst_db")" = "$db_id"
check_volume "$trial" "$work" "$dst_db"
test "$(docker ps -aq --no-trunc --filter "$filter")" = "$dst_db"
ready() {
  docker exec "$dst_db" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U atoms -d atoms'
}
for i in {1..60}; do if ready; then break; fi; sleep 1; done
ready
test "$(sql "$dst_db" "$identity")" = 'atoms|atoms|atoms|17'
empty_sql="SELECT count(*) FROM pg_tables WHERE schemaname !~ '^pg_' AND schemaname <> 'information_schema';"
test "$(sql "$dst_db" "$empty_sql")" = 0
ATOMS_IMAGE_STEP=3
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 4. Restore and compare

Stay in the same Bash shell. To test a separately stored copy, set `backup` to its verified directory. Restore the whole application database as `atoms` for this default single-role deployment. Web creates tables on startup, so wait until restore and comparison are complete before starting it. If anything fails, keep the evidence and use a fresh volume for the next attempt.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 3 ]]; then
openssl dgst -sha256 -binary < "$backup/atoms.dump" | cmp - "$backup/atoms.sha256"
test "$dst_db" = "$(service_id "$trial" "$work" db)"
check_volume "$trial" "$work" "$dst_db"
test "$trial" != "$source_project"
test "$dst_db" != "$src_db"
test "$(docker ps -aq --no-trunc --filter "$filter")" = "$dst_db"
test "$(sql "$dst_db" "$empty_sql")" = 0
docker exec -i "$dst_db" pg_restore -w -U atoms -d atoms --exit-on-error \
  --single-transaction --no-owner --no-privileges < "$backup/atoms.dump"
sql "$dst_db" "$counts" > "$work/restored.txt"
diff -u "$backup/counts.txt" "$work/restored.txt"
cat "$work/restored.txt"
ATOMS_IMAGE_STEP=4
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 5. Open the restored project

Start the matching Web image and check the port, database volume, health and counts.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 4 ]]; then
check_stack() {
  local db web
  db=$(service_id "$trial" "$work" db)
  web=$(service_id "$trial" "$work" web)
  check_volume "$trial" "$work" "$db"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$web_id"
  test "$(docker port "$web" 5173/tcp)" = "127.0.0.1:$PORT"
  empty docker port "$db"
  sql "$db" "$counts" > "$work/online.txt"
  diff -u "$backup/counts.txt" "$work/online.txt"
  curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health"
}
start web
test "$dst_db" = "$(service_id "$trial" "$work" db)"
dst_web=$(service_id "$trial" "$work" web)
check_stack
ATOMS_IMAGE_STEP=5
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

Expect `status=ok`, `provider=disabled`, `generation=false` and `trials=true`. Use your original browser profile and hostname with the rehearsal port, for example `http://127.0.0.1:25174`. Cookies can be shared across ports on the same host. Visit only the verified rehearsal instance. Keep `localhost` and `127.0.0.1` distinct.

Open the reference project in the project list. Check the active version, application records, styling and saved verification report. Refresh and repeat. If projects are missing, first check the browser session, address and version.

## 6. Recreate both rehearsal containers

Run only for the new rehearsal project. Keep the original installation available and leave traffic unchanged.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 5 ]]; then
check_stack
test "$dst_db" = "$(service_id "$trial" "$work" db)"
test "$dst_web" = "$(service_id "$trial" "$work" web)"
start --force-recreate db web
check_stack
new_db=$(service_id "$trial" "$work" db)
new_web=$(service_id "$trial" "$work" web)
test "$dst_db" != "$new_db"
test "$dst_web" != "$new_web"
ATOMS_IMAGE_STEP=6
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

Reopen the project list and refresh the same project. Verify its records, version, styling and checks again. Matching counts alone cannot verify individual records, permissions or application logic. After the rehearsal, verify `trial` and `work` in the same shell and use `rehearse stop` to pause it. Retain its separate directory, password and volume. Plan a real cutover separately, including a write freeze, final backup, session checks and rollback.

For routine use, run `./scripts/try-image.sh start` from the original directory with the original PORT and ATOMS_IMAGE_TAG. The launcher's `stop` pauses both services. Its `down` removes containers and the network while retaining the volume. Back up before stopping. Never restore over the original database, delete the original volume, use `down -v` or prune volumes.
