# Upgrade and roll back a pinned Web image

[简体中文](image-upgrade.md) · [Image installation](self-host.en.md#image-install)

Use this guide for a local installation managed by `scripts/try-image.sh`, for example a change from `sha-b352bd391a84` to another published tag. **Change only the Web image and keep the original PostgreSQL 17 volume.** The launcher's `down` removes containers and the network. Never add `-v`, delete volumes, replace the password or restore a dump over the original database.

## 1. Pause writes and verify both releases

- Follow the [backup and recovery guide](image-recovery.en.md) to verify restoration into a separate new volume. On an isolated copy, test reads and writes with the original image, the target and then the original again. Recreating containers with one release cannot prove compatibility across releases. For a database move, a PostgreSQL major upgrade or incompatible data formats, keep the original database intact and migrate a separate copy.
- Keep both original images and pull the approved target tag in advance. Pause new writes and wait for pending saves. As the original non-root user, open a dedicated Bash shell in the original directory and repeat **sections 1–2** of the backup guide. Keep the final backup and the original password. Stop after section 2 at the `atoms-image>` prompt. Keep the original browser profile and Docker context. Run blocks in order and stop on any failure.
- Replace the placeholder below with the target tag. If the original uses `latest`, identify the running version and plan its rollback separately. This guide requires two pinned tags. Compare both local image IDs and repository digests with your release records before proceeding.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == 2 ]]; then
set -euo pipefail
NEW_TAG=sha-xxxxxxxxxxxx
OLD_TAG=${web_ref##*:}
[[ $OLD_TAG =~ ^sha-[0-9a-f]{12}$ && $NEW_TAG =~ ^sha-[0-9a-f]{12}$ && $OLD_TAG != "$NEW_TAG" ]] || exit 1
repo=ikarishinji/atoms-demo
binding=$(docker port "$src_web" 5173/tcp)
[[ $binding =~ ^127\.0\.0\.1:[0-9]{4,5}$ ]] || exit 1
export PORT=${binding##*:}
vol=${source_project}_image_db_data
born=$(docker volume inspect -f '{{.CreatedAt}}' "$vol")
new_id=$(docker image inspect -f '{{.Id}}' "$repo:$NEW_TAG")
[[ -n $born && -n $new_id && $new_id != "$web_id" ]] || exit 1
docker image inspect -f '{{.Id}} {{json .RepoDigests}}' "$web_ref" "$repo:$NEW_TAG"
ATOMS_IMAGE_STEP=pinned
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

## 2. Switch images while writes remain paused

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == pinned ]]; then
switch_web() {
  local from=$1 current=$2 to=$3 expected=$4 web db
  test "$PWD" = "$source_dir"
  web=$(service_id "$source_project" "$source_dir" web)
  db=$(service_id "$source_project" "$source_dir" db)
  check_volume "$source_project" "$source_dir" "$db"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$current"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker port "$web" 5173/tcp)" = "$binding"
  test "$(sql "$db" "$counts")" = "$(cat "$backup/counts.txt")"
  test "$(docker image inspect -f '{{.Id}}' "$repo:$from")" = "$current"
  test "$(docker image inspect -f '{{.Id}}' "$repo:$to")" = "$expected"
  test "$(docker image inspect -f '{{.Id}}' postgres:17-alpine)" = "$db_id"
  ATOMS_IMAGE_TAG="$from" ./scripts/try-image.sh down
  test "$(docker volume inspect -f '{{.CreatedAt}}' "$vol")" = "$born"
  ATOMS_IMAGE_TAG="$to" ./scripts/try-image.sh start
  web=$(service_id "$source_project" "$source_dir" web)
  db=$(service_id "$source_project" "$source_dir" db)
  check_volume "$source_project" "$source_dir" "$db"
  test "$(docker inspect -f '{{.Image}}' "$web")" = "$expected"
  test "$(docker inspect -f '{{.Image}}' "$db")" = "$db_id"
  test "$(docker port "$web" 5173/tcp)" = "$binding"
  test "$(sql "$db" "$counts")" = "$(cat "$backup/counts.txt")"
  curl --noproxy '*' -fsS "http://127.0.0.1:$PORT/api/health"
}
switch_web "$OLD_TAG" "$web_id" "$NEW_TAG" "$new_id"
ATOMS_IMAGE_STEP=updated
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

Expect `status=ok`, `provider=disabled`, `generation=false` and `trials=true`. In the original browser at the same address, open the reference project. Check the active version, records, styling and saved reports, then reload and check again. If you accept the result, record the port and new tag for future starts and resume writes.

## 3. Optional rollback

Use the same Bash shell only **while writes remain paused, both services are healthy and the original version has passed read/write checks against the current data**. Repeat the browser checks in section 2 and keep the original tag for future starts.

```bash
if [[ ${ATOMS_IMAGE_PARENT:-} == "$PPID" && ${ATOMS_IMAGE_STEP:-} == updated ]]; then
switch_web "$NEW_TAG" "$new_id" "$OLD_TAG" "$web_id"
ATOMS_IMAGE_STEP=rolled-back
else
  printf '%s\n' 'Skipped. Check the atoms-image prompt and step order.' >&2
fi
```

Rolling back Web keeps the current database state. If startup or checks fail, the original shell is lost, writes have resumed or compatibility is uncertain, pause writes and preserve the installation. Compare the current data with the pre-upgrade backup on an isolated copy and plan how to keep later records before deciding how to proceed.
