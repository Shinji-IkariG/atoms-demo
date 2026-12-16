"""Local Ubuntu release checks. Run from the repository root."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile


def git(*args):
    return subprocess.check_output(["git", *args])


def clean(base):
    if git("rev-parse", "--show-prefix").strip():
        raise ValueError("run from repository root")
    head = git("rev-parse", "HEAD").decode().strip()
    print(f"HEAD={head}", flush=True)
    if head != base:
        raise ValueError("expected full commit ID does not match HEAD")
    if git("status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"):
        raise ValueError("dirty worktree")


# Data formats require an explicit project path.
PROJECT_FILES = {
    "docs/images/home.png", "docs/images/workspace.png", "docs/images/walkthrough.gif",
    "docs/images/manual-home.png", "docs/images/approved-workspace.png", "docs/images/manual-version.png",
    "LICENSE", ".dockerignore", ".gitignore", ".env.example", "Dockerfile",
    "compose.yaml", "compose.local.yaml", "compose.image.yaml", "orca.yaml", "pnpm-lock.yaml",
    "package.json", "tsconfig.json", "server/schema.sql",
}
SOURCE_SUFFIXES = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".sh",
    ".css", ".html", ".svg", ".md", ".mdx",
}

BLOCK = re.compile(
    r"(^|/)(?:\.env[^/]*|[^/]*\.env|\.local|\.ssh|\.aws|\.npmrc|\.netrc|\.auth|\.codex|"
    r"id_(?:rsa|ed25519)|auth\.json|storageState\.json|cookies[^/]*|private[._-][^/]*|private|secrets?|credentials?|"
    r"data|runtime|uploads|logs|backups?|pgdata|node_modules|dist|build|coverage|test-results|"
    r"playwright-report|[^/]*\.(?:pem|key|p12|pfx|sqlite.*|db.*|log|dump|bak|zip|gz))(/|$)|"
    r"(?:secret|credential|private|token)[._-].*\.(?:json|txt|ya?ml)|(?:secrets?|credentials?|token)\.(?:json|txt|ya?ml)$",
    re.I,
)
SECRET = re.compile(
    rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-|gh[pousr]_|github_pat_|AKIA)[\w-]{16,}|"
    rb'''(?:api[_-]?key|password|secret|token)["']?\s*[:=]\s*["'][a-z0-9_+./-]{10,}["']|(?m:^[A-Z_]*(?:TOKEN|PASSWORD|API_KEY|SECRET)=[a-z0-9_+./-]{8,})''',
    re.I,
)


def manifest(head):
    if git("ls-files", "-ci", "--exclude-standard", "-z"):
        raise ValueError("blocked path tracked despite ignore rules")
    files = {}
    for entry in git("ls-tree", "-rz", head).split(b"\0")[:-1]:
        meta, raw = entry.split(b"\t", 1)
        mode, _, oid = meta.decode().split()
        name = raw.decode()
        if name not in PROJECT_FILES and Path(name).suffix not in SOURCE_SUFFIXES:
            raise ValueError("blocked path outside release allowlist")
        if mode not in ("100644", "100755") or (name != ".env.example" and BLOCK.search(name)):
            raise ValueError("blocked path or unsupported file type")
        files[name] = (int(mode, 8) & 0o777, oid)
    return files


def scan(data, source):
    match = SECRET.search(data)
    if match:
        line = data.count(b"\n", 0, match.start()) + 1
        raise ValueError(f"blocked potential credential in {source} at line {line}")


def verify(path, files):
    # Read through the gzip trailer, then compare every member with its Git blob.
    subprocess.run(["gzip", "-t", path], check=True)
    with tarfile.open(path, "r:gz") as archive:
        for member in archive:
            if member.isdir() and any(name.startswith(member.name + "/") for name in files):
                continue
            if not member.isfile() or member.name not in files:
                raise ValueError("unexpected archive member")
            mode, oid = files.pop(member.name)
            data = archive.extractfile(member).read()
            scan(data, "archive")
            digest = hashlib.new("sha1" if len(oid) == 40 else "sha256")
            digest.update(f"blob {len(data)}\0".encode())
            digest.update(data)
            if digest.hexdigest() != oid or member.mode != mode:
                raise ValueError("archive content or mode mismatch")
    if files:
        raise ValueError("incomplete archive")


def pack(head):
    files = manifest(head)
    out = Path(".local/release")
    if out.resolve() != Path.cwd() / out:
        raise ValueError("unsafe output directory")
    out.mkdir(parents=True, exist_ok=True)
    name = f"atoms-demo-{head}.tar.gz"
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        path = Path(tmp) / name
        raw = Path(tmp) / "source.tar"
        subprocess.run(["git", "-c", "tar.umask=0022", "archive", "--format=tar",
                        "-o", raw, head], check=True)
        with path.open("wb") as dest:
            subprocess.run(["gzip", "-n", "-9", "-c", raw], stdout=dest, check=True)
        verify(path, files)
        with path.open("rb") as src:
            line = hashlib.file_digest(src, "sha256").hexdigest() + "  " + name
        checksum = path.with_suffix(".gz.sha256")
        checksum.write_text(line + "\n")
        clean(head)
        path.replace(out / name)
        checksum.replace(out / checksum.name)
        print(line)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["preflight", "check", "archive", "all"])
    parser.add_argument("base", help="expected full HEAD commit ID")
    args = parser.parse_args()
    os.umask(0o077)
    clean(args.base)
    if args.command != "archive":
        files = manifest(args.base)
        for _, oid in files.values():
            scan(git("cat-file", "blob", oid), "Git blob")
    if args.command in ("check", "all"):
        runner = "scripts/workspace.ts"
        if runner not in files or not Path(runner).is_file():
            raise ValueError("missing tracked workspace runner")
        result = subprocess.run(["node", runner, "run", "check"])
        print(f"workspace check: {'FAIL' if result.returncode else 'PASS'} ({result.returncode})")
        result.check_returncode()
        clean(args.base)
    else:
        print("workspace check: SKIPPED")
    if args.command in ("archive", "all"):
        pack(args.base)
    print(args.command, "PASS")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError, tarfile.TarError) as error:
        sys.exit(f"FAIL: {error}")
