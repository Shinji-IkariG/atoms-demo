"""Offline release rehearsal: real local Git and index checker, simulated GitHub and Buildx."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

SOURCE = "https://github.com/Shinji-IkariG/atoms-demo"
IMAGE = "docker.io/ikarishinji/atoms-demo"
OCI = "org.opencontainers.image."
SCRIPT = Path(__file__).resolve()


def digest(raw):
    return "sha256:" + hashlib.sha256(raw).hexdigest()


def docker(args):
    tmp = Path(os.environ["TMPDIR"])
    head, case = os.environ["REV"], os.environ["CASE"]
    version = "sha-" + head[:12]
    tag = IMAGE + ":" + version
    index, latest = tmp / "sha", tmp / "latest"
    with (tmp / "log").open("a") as log:
        print(" ".join(args), file=log)
    if args == ["buildx", "version"]:
        return
    if args[:2] == ["buildx", "build"]:
        assert args[-1] == "-" and sys.stdin.buffer.read() == (tmp / "expected").read_bytes()
        assert args[args.index("--platform")+1] == "linux/amd64,linux/arm64"
        assert args.count("--tag") == 1 and args[args.index("--tag")+1] == tag
        assert not any(":latest" in arg or arg == "-t" for arg in args)
        assert {"--provenance=mode=min", "--sbom=true", "type=registry,oci-mediatypes=true"} <= set(args)
        values = {x: [args[i+1] for i, arg in enumerate(args) if arg == x]
                  for x in ("--label", "--annotation", "--build-arg")}
        labels = dict(pair.split("=", 1) for pair in values["--label"])
        assert values["--annotation"] == ["index:"+pair for pair in values["--label"]]
        assert set(values["--build-arg"]) == {"BUILD_DATE="+labels[OCI+"created"], "VCS_REF="+head, "VERSION="+version}
        manifests = []
        for arch in ("amd64", "arm64"):
            entry = {"mediaType": "application/vnd.oci.image.manifest.v1+json", "size": 4,
                     "platform": {"os": "linux", "architecture": arch}, "digest": digest(arch.encode())}
            manifests.append(entry)
            if case != "unsigned":
                manifests.append(dict(entry, digest=digest(("att"+arch).encode()),
                                      platform={"os": "unknown", "architecture": "unknown"},
                                      annotations={"vnd.docker.reference.type": "attestation-manifest",
                                                   "vnd.docker.reference.digest": entry["digest"]}))
        if case == "foreign":
            labels[OCI+"revision"] = head[:12] + "f"*28
        if case == "duplicate":
            manifests.append(manifests[0])
        index.write_text(json.dumps(dict(schemaVersion=2, mediaType="application/vnd.oci.image.index.v1+json",
                                         annotations=labels, manifests=manifests), indent=2))
        Path(args[args.index("--metadata-file")+1]).write_text(json.dumps({
            "containerimage.digest": digest(index.read_bytes()) if case != "digest" else digest(b"other")}))
        if case == "moved":
            (tmp / "moved").touch()
        return
    if args[:4] == ["buildx", "imagetools", "inspect", "--raw"]:
        assert args[4] in (tag, IMAGE+":latest")
        file = index if args[4] == tag else latest
        if case == "denied":
            sys.exit("permission denied")
        if case == "indeterminate" and file == index:
            sys.exit("failed to resolve manifest unknown: authentication required")
        if not file.exists():
            sys.exit("ERROR: "+args[4]+": not found")
        sys.stdout.buffer.write(file.read_bytes())
        return
    pinned = IMAGE+"@"+digest(index.read_bytes())
    if args == ["buildx", "imagetools", "inspect", "--format", "{{json .Image}}", pinned]:
        labels = json.loads(index.read_bytes())["annotations"]
        configs = {"linux/"+a: {"os": "linux", "architecture": a, "config": {"Labels": labels.copy()}}
                   for a in ("amd64", "arm64")}
        if case == "config":
            configs["linux/arm64"]["config"]["Labels"][OCI+"revision"] = "0"*40
        if case == "race":
            latest.write_bytes(b"concurrent release")
        if case == "sha-race":
            index.write_bytes(index.read_bytes() + b"\n")
        if case == "main-race":
            (tmp / "moved").touch()
        print(json.dumps(configs))
        return
    assert args == ["buildx", "imagetools", "create", "--tag", IMAGE+":latest", pinned]
    if case == "outage":
        sys.exit("simulated promotion failure")
    latest.write_bytes(index.read_bytes() + (b"\n" if case == "changed" else b""))


def rehearse(tmp):
    repo, tools = tmp / "repo", tmp / "bin"
    tools.mkdir()
    repo.mkdir()
    (repo / "scripts").mkdir()
    (repo / "tests").mkdir()
    shutil.copyfile(SCRIPT, repo / "tests" / SCRIPT.name)
    for name in ("publish-image.sh", "check-image.py", "release.py"):
        shutil.copyfile(SCRIPT.parents[1] / "scripts" / name, repo / "scripts" / name)
    (repo / "Dockerfile").write_text("FROM scratch\n")
    (repo / ".dockerignore").touch()
    (repo / ".gitignore").write_text("ignored/\n")
    (repo / "ignored").mkdir()
    (repo / "ignored" / "local").write_text("must not be sent")
    env = dict(HOME=str(tmp), TMPDIR=str(tmp), PATH=str(tools)+":/usr/bin:/bin",
               GIT_CONFIG_NOSYSTEM="1", GIT_ALLOW_PROTOCOL="file", REAL_GIT=shutil.which("git"),
               CHECK=str(SCRIPT), SOURCE=SOURCE)
    (tools / "python3").symlink_to(sys.executable)
    (tools / "docker").write_text('#!/bin/sh\nexec python3 -I "$CHECK" docker "$@"\n')
    (tools / "git").write_text("""#!/bin/sh
case " $* " in
  *" ls-remote --exit-code "*)
    case " $* " in *" $SOURCE.git refs/heads/main ") ;; *) exit 2;; esac
    if [ -f "$TMPDIR/moved" ]; then REV=other; fi
    printf '%s\\trefs/heads/main\\n' "$REV"; exit 0;;
esac
exec "$REAL_GIT" "$@"
""")
    for tool in ("git", "docker"):
        (tools / tool).chmod(0o700)

    def git(*args):
        return subprocess.check_output(["git", *args], cwd=repo, env=env)

    git("init", "-q", "--template=")
    git("symbolic-ref", "HEAD", "refs/heads/main")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
    git("remote", "add", "origin", "git@github.com:Shinji-IkariG/atoms-demo.git")
    env["REV"] = git("rev-parse", "HEAD").decode().strip()
    (tmp / "expected").write_bytes(git("-c", "tar.umask=0022", "archive", "--format=tar", "HEAD"))
    index, latest, log = tmp / "sha", tmp / "latest", tmp / "log"

    def run(case, *args, ok=False, build=False, promote=False):
        log.write_text("")
        before = latest.read_bytes() if latest.exists() else None
        result = subprocess.run(["/bin/bash", "scripts/publish-image.sh", *args], cwd=repo,
                                env=dict(env, CASE=case), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        calls = log.read_text()
        assert (result.returncode == 0) == ok, (case, result.stdout)
        assert calls.count("buildx build ") == int(build), (case, result.stdout)
        assert calls.count("imagetools create ") == int(promote), (case, result.stdout)
        if args[:2] != ("--push", "--promote-only"):
            assert ":latest" not in calls, (case, calls)
            assert (latest.read_bytes() if latest.exists() else None) == before, case
        else:
            assert not build
        if ok and args:
            sha_digest = digest(index.read_bytes())
            tag = IMAGE + ":sha-" + env["REV"][:12]
            assert calls.count("inspect --raw " + tag + "\n") >= 2, calls
            assert "inspect --format {{json .Image}} " + IMAGE + "@" + sha_digest in calls
            assert "Verified " + tag + " @ " + sha_digest in result.stdout
            if build:
                assert "Verified candidate " + tag + " @ " + sha_digest in result.stdout
            else:
                assert latest.read_bytes() == index.read_bytes()
                assert "Verified " + IMAGE + ":latest @ " + sha_digest in result.stdout
        print("OK", case)

    run("dry", ok=True)
    assert log.read_text() == "buildx version\n"
    run("missing-push", "--promote-only", digest(b""))
    run("bad-digest", "--push", "--promote-only", "sha256:abc")
    run("denied", "--push")
    run("indeterminate", "--push")
    (repo / "untracked").touch()
    run("dirty", "--push")
    (repo / "untracked").unlink()
    git("remote", "set-url", "origin", "https://github.com/other/atoms-demo.git")
    run("fork", "--push")
    git("remote", "set-url", "origin", SOURCE)
    git("remote", "set-url", "--push", "origin", "https://github.com/other/atoms-demo.git")
    run("fork-push", "--push")
    git("remote", "set-url", "--push", "origin", SOURCE+".git")
    git("checkout", "-q", "--detach")
    run("detached", "--push")
    git("checkout", "-q", "main")
    lock = repo / ".git" / "atoms-publish.lock"
    lock.mkdir()
    run("locked", "--push")
    lock.rmdir()
    for case in ("digest", "foreign", "duplicate", "config", "unsigned", "moved", "sha-race"):
        run(case, "--push", build=True)
        if case == "foreign":
            run("foreign-retry", "--push", "--promote-only", digest(index.read_bytes()))
        if case == "moved":
            run("out-of-sync", "--push")
        for file in (index, latest, tmp / "moved"):
            if file.exists():
                file.unlink()
    run("missing-sha", "--push", "--promote-only", digest(b"missing"))
    run("publish-sha-only", "--push", ok=True, build=True)
    assert not latest.exists()
    run("no-overwrite", "--push")
    run("wrong-retry", "--push", "--promote-only", digest(b"other"))
    args = ("--push", "--promote-only", digest(index.read_bytes()))
    run("outage", *args, promote=True)
    assert not latest.exists()
    run("retry", *args, ok=True, promote=True)
    run("already-promoted", *args, ok=True)
    assert latest.read_bytes() == index.read_bytes()
    index.unlink()
    latest.write_bytes(b"previous release")
    run("publish-preserve-latest", "--push", ok=True, build=True)
    raw = index.read_bytes()
    args = ("--push", "--promote-only", digest(raw))
    run("config", *args)
    run("main-race", *args)
    (tmp / "moved").unlink()
    run("sha-race", *args)
    index.write_bytes(raw)
    assert latest.read_bytes() == b"previous release"
    run("race", *args)
    assert latest.read_bytes() == b"concurrent release"
    run("changed", *args, promote=True)
    assert latest.read_bytes() != raw
    run("explicit-promotion", *args, ok=True, promote=True)
    assert latest.read_bytes() == raw


if __name__ == "__main__":
    if sys.argv[1:2] == ["docker"]:
        docker(sys.argv[2:])
    else:
        with tempfile.TemporaryDirectory() as directory:
            rehearse(Path(directory))
