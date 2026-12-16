#!/usr/bin/env bash
# Run at the repository root. Requires Git, Python 3 and a trusted local Buildx builder.
set -euo pipefail
umask 077
export GIT_TERMINAL_PROMPT=0 GIT_NO_REPLACE_OBJECTS=1
repo=https://github.com/Shinji-IkariG/atoms-demo
image=docker.io/ikarishinji/atoms-demo
usage='scripts/publish-image.sh [--push [--promote-only sha256:<64 lowercase hex digits>]]'
fail() { printf 'publish-image: %s\n' "$*" >&2; exit 1; }
valid_digest() { [[ $1 =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Invalid index digest.'; }
digest=
promote=0
case $# in
  0) ;;
  1) case $1 in --help|-h) echo "$usage"; exit 0;; --push) ;; *) fail "$usage";; esac ;;
  3) [[ $1 == --push && $2 == --promote-only ]] || fail "$usage"
     digest=$3; valid_digest "$digest"; promote=1 ;;
  *) fail "$usage" ;;
esac

root=$(git rev-parse --show-toplevel)
[[ $root == "$(pwd -P)" ]] || fail 'Run from the repository root.'
head=$(git rev-parse --verify HEAD)
version=sha-${head:0:12}
tag=$image:$version
latest=$image:latest
check_origin() {
  case ${1%.git} in
    "$repo"|git@github.com:Shinji-IkariG/atoms-demo|ssh://git@github.com/Shinji-IkariG/atoms-demo) ;;
    *) fail 'Expected a single canonical atoms-demo origin for fetch and push.' ;;
  esac
}
check_main() {
  local status remote
  [[ $(git symbolic-ref -q HEAD) == refs/heads/main && $(git rev-parse HEAD) == "$head" ]] ||
    fail 'HEAD must stay on the same main commit.'
  status=$(git status --porcelain --untracked-files=all --ignore-submodules=none)
  [[ -z $status ]] || fail 'Commit or remove pending changes before publishing.'
  check_origin "$(git remote get-url --all origin)"
  check_origin "$(git remote get-url --push --all origin)"
  [[ $(git ls-remote --get-url "$repo.git") == "$repo.git" ]] || fail 'Unexpected GitHub URL rewrite.'
  remote=$(GIT_ASKPASS=false git -c credential.helper= -c http.extraHeader= -c http.followRedirects=false \
    ls-remote --exit-code "$repo.git" refs/heads/main) || fail 'Cannot verify public GitHub main.'
  [[ $remote == "$head"$'\t'refs/heads/main ]] || fail 'GitHub main does not match HEAD.'
}

check_main
git ls-files --error-unmatch Dockerfile .dockerignore scripts/{publish-image.sh,check-image.py,release.py} >/dev/null
python3 -I scripts/release.py preflight "$head"
docker buildx version
printf '%s @ %s -> %s\n' "$repo" "$head" "$tag"
if (( $# == 0 )); then
  echo 'Preflight only. No build, registry access or push. Pass --push to publish.'
  exit 0
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/atoms-publish.XXXXXXXX")
lock=
cleanup() {
  local file
  if [[ -n $lock ]]; then rmdir "$lock"; fi
  for file in "$tmp"/*; do [[ ! -f $file ]] || rm -- "$file"; done
  rmdir "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
dir=$(git rev-parse --git-common-dir)/atoms-publish.lock
mkdir "$dir" || fail 'Cannot acquire the local release lock. Check for another publisher.'
lock=$dir
git show "$head:scripts/check-image.py" > "$tmp/check.py"

# Preserve exact bytes. Never infer a missing tag from a network or login failure.
read_index() {
  if docker buildx imagetools inspect --raw "$1" > "$tmp/index" 2> "$tmp/error"; then
    python3 -I -c 'import hashlib,sys; print("sha256:"+hashlib.sha256(sys.stdin.buffer.read()).hexdigest())' < "$tmp/index"
  elif [[ ! -s $tmp/index ]] && grep -Eq "(^|: )(MANIFEST_UNKNOWN|manifest unknown|([^ ]*/)?ikarishinji/atoms-demo:${1##*:}: not found)$" "$tmp/error"; then
    echo absent
  else
    fail "Cannot inspect $1. Check the registry, connection and Docker login."
  fi
}
verify_tag() {
  [[ $(read_index "$1") == "$digest" ]] || fail "Digest mismatch for $1. Inspect both tags before retrying."
  printf 'Verified %s @ %s\n' "$1" "$digest"
}

if (( promote )); then
  # Observe latest only for an explicit promotion. Recheck after validation.
  previous=$(read_index "$latest")
else
  existing=$(read_index "$tag")
  [[ $existing == absent ]] || fail 'SHA tag already exists. Check the original build record and native tests before promotion.'
  git -c tar.umask=0022 archive --format=tar "$head" > "$tmp/source.tar"
  created=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  metadata=()
  for value in "source=$repo" "revision=$head" "version=$version" "created=$created"; do
    metadata+=(--label "org.opencontainers.image.$value" --annotation "index:org.opencontainers.image.$value")
  done
  check_main
  BUILDX_GIT_INFO=0 BUILDX_GIT_LABELS=0 docker buildx build --platform linux/amd64,linux/arm64 --tag "$tag" \
    --output type=registry,oci-mediatypes=true --metadata-file "$tmp/build.json" \
    --provenance=mode=min --sbom=true "${metadata[@]}" \
    --build-arg "VERSION=$version" --build-arg "VCS_REF=$head" --build-arg "BUILD_DATE=$created" \
    - < "$tmp/source.tar"
  digest=$(python3 -I -c 'import json,sys; print(json.load(sys.stdin)["containerimage.digest"])' < "$tmp/build.json")
  valid_digest "$digest"
  printf 'Build index digest (verification pending): %s\n' "$digest"
fi

verify_tag "$tag"
python3 -I "$tmp/check.py" "$tmp/index"
docker buildx imagetools inspect --format '{{json .Image}}' "$image@$digest" > "$tmp/configs"
python3 -I - "$tmp/index" "$tmp/configs" "$repo" "$head" "$version" <<'PY'
import json, re, sys
_, index_file, config_file, source, revision, version = sys.argv
with open(index_file, "rb") as f:
    index = json.load(f)
with open(config_file, "rb") as f:
    configs = list(json.load(f).values())
prefix = "org.opencontainers.image."
annotations = index.get("annotations", {})
created = annotations.get(prefix+"created", "")
if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", created):
    sys.exit("Missing or invalid build date.")
if sorted((c["os"], c["architecture"]) for c in configs) != [("linux", "amd64"), ("linux", "arm64")]:
    sys.exit("Expected both Linux platform configs.")
for fields in [annotations] + [c["config"].get("Labels", {}) for c in configs]:
    for key, value in dict(source=source, revision=revision, version=version, created=created).items():
        if fields.get(prefix+key) != value:
            sys.exit("Image identity mismatch: "+key)
images = {m["digest"] for m in index["manifests"] if m["platform"]["os"] == "linux"}
refs = {m.get("annotations", {}).get("vnd.docker.reference.digest") for m in index["manifests"]}
if not images <= refs:
    sys.exit("Missing platform attestation.")
PY

verify_tag "$tag"
check_main
if (( ! promote )); then
  printf 'Verified candidate %s @ %s. No latest update.\n' "$tag" "$digest"
  printf 'Test this digest on native linux/amd64 and linux/arm64 before explicit promotion.\n'
  exit 0
fi

# A single digest-pinned index is copied byte-for-byte. Do not add options that mutate it.
current=$(read_index "$latest")
if [[ $current != "$digest" ]]; then
  [[ $current == "$previous" ]] || fail 'Another publisher changed latest. Review before retrying.'
  docker buildx imagetools create --tag "$latest" "$image@$digest"
fi
verify_tag "$latest"
verify_tag "$tag"
check_main
printf 'Published %s and latest @ %s\n' "$tag" "$digest"
