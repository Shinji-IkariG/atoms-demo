"""Offline launcher regression. Run python3 -I tests/try-image.py as a non-root user.

Each case uses real Bash, a private fake CLI directory and an empty fake engine.
No Docker daemon, host port scan, network, existing clone state or user secret is used.
The fake engine checks lifecycle commands. It does not emulate a running database.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve()
PROJECT = "atoms-demo-image"
VOLUME = PROJECT + "_image_db_data"
NETWORK = PROJECT + "_private"
IMAGE = "ikarishinji/atoms-demo:"
DB = "postgres:17-alpine"


def option(args, *names):
    return next((args[i+1] for i, arg in enumerate(args[:-1]) if arg in names), "")


def docker(args):
    env = os.environ
    root = Path(env["FAKE_ENGINE"])
    file = root / "resources"
    state = json.loads(file.read_text())
    owner = str(Path.cwd())
    image = IMAGE + env.get("ATOMS_IMAGE_TAG", "latest")
    fault = env.get("FAULT")
    containers = state.get("containers", {})
    with (root / "calls").open("a") as log:
        print(" ".join(args), file=log)

    if args[:2] == ["context", "inspect"]:
        if fault == "context":
            sys.exit("mock context detail")
        return print("ssh://host.invalid" if fault == "remote" else "unix:///mock/socket")
    if args[:2] == ["compose", "version"]:
        if fault == "compose":
            sys.exit("mock compose detail")
        return print("Docker Compose version v2")
    if args[0] == "version":
        if fault == "daemon":
            sys.exit("mock daemon detail")
        return print("mock engine version")
    if args[0] == "stop":
        assert args[1:] and all(containers.get(cid) == owner for cid in args[1:])
        if "web" in args:
            state["running"] = False
        state.setdefault("stopped", []).extend(args[1:])
        file.write_text(json.dumps(state))
        return
    if args[0] == "compose":
        assert option(args, "-p", "--project-name") == PROJECT
        assert option(args, "--env-file") == "/dev/null" or env.get("COMPOSE_DISABLE_ENV_FILE") == "1"
        assert not ({"COMPOSE_FILE", "COMPOSE_PROJECT_NAME", "COMPOSE_PROFILES"} & env.keys())
        assert (env["ATOMS_UID"], env["ATOMS_GID"]) == (str(os.getuid()), str(os.getgid()))
        files = [args[i+1] for i, arg in enumerate(args) if arg in {"-f", "--file"}]
        assert "compose.image.yaml" in [Path(f).name for f in files]
        overrides = sys.stdin.read() if "-" in files else ""
        assert not re.search(r"bridge|GENERATION_MODE|docker\.sock|\.codex", overrides)
        if "config" in args and "--images" in args:
            return print(DB, "other/image" if fault == "images" else image, sep="\n")
        if "up" in args:
            assert {"--no-build", "--wait", "--no-recreate"} <= set(args)
            assert "--force-recreate" not in args
            if "web" in containers:
                assert option(args, "--pull") == "never"
            pw = Path(".local/pg-password")
            assert stat.S_IMODE(pw.stat().st_mode) == 0o600 and pw.stat().st_uid == os.getuid()
            assert pw.stat().st_nlink == 1 and pw.stat().st_size > 0
            if fault == "unhealthy":
                sys.exit(17)
            state.setdefault("volume", owner)
            state.setdefault("network", owner)
            state["containers"] = {"db": owner, "web": owner}
            state.update(running=True, port=env["PORT"], image=image)
        elif "stop" in args:
            state["running"] = False
            state["stopped"] = list(containers)
        elif "down" in args:
            assert not {"-v", "--volumes", "--remove-orphans", "--rmi"}.intersection(args)
            state["containers"] = {}
            state.pop("network", None)
        else:
            raise ValueError("unexpected compose operation")
        file.write_text(json.dumps(state))
        return

    flt = option(args, "--filter", "-f")
    fmt = option(args, "--format")
    if args[0] in ("network", "volume"):
        kind = args[0]
        name = VOLUME if kind == "volume" else NETWORK
        if args[1] == "ls":
            if fault == "inventory":
                sys.exit(19)
            by_name = flt.startswith("name=")
            if kind in state and (by_name or state[kind] != "unlabelled"):
                print(name)
            return
        if args[1] == "inspect" and name in args:
            return print(state[kind])

    if args[0] == "ps" or args[:2] == ["container", "ls"]:
        if flt.startswith(("volume=", "network=")) and fault == "attachments":
            sys.exit(21)
        if flt == "volume=" + VOLUME:
            ids = ["db"] if "db" in containers else []
            if state.get("borrower"):
                ids.append("borrower")
            if state.get("web_mount"):
                ids.append("web")
        elif flt == "network=" + NETWORK:
            ids = list(containers)
            if state.get("network_guest"):
                ids.append("guest")
        elif flt.startswith(("label=", "name=")):
            ids = list(containers)
            if state.get("reserved") and flt.startswith("name="):
                ids.append("reserved")
        else:
            raise ValueError("unknown container filter")
        return print("\n".join(ids))

    if "inspect" in args:
        cid = next(c for c in args if c in containers)
        if "working_dir" in fmt or "try-root" in fmt:
            return print(containers[cid])
        if "compose.service" in fmt:
            return print(cid)
        if ".State.Running" in fmt:
            return print(str(state["running"]).lower())
        if ".Config.Image" in fmt:
            return print(state["image"] if cid == "web" else DB)
        if ".HostConfig.PortBindings" in fmt:
            return print("127.0.0.1:" + state["port"])
    raise ValueError("unknown Docker command")


class Launcher(unittest.TestCase):
    def checkout(self, name):
        dest = self.tmp / name
        (dest / "scripts").mkdir(parents=True)
        for path in ("compose.image.yaml", "scripts/try-image.sh"):
            shutil.copyfile(HERE.parents[1] / path, dest / path)
        return dest

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name).resolve()
        self.repo = self.checkout("checkout with spaces")
        self.pw = self.repo / ".local/pg-password"
        self.file = self.tmp / "resources"
        self.file.write_text("{}")
        tools = self.tmp / "bin"
        tools.mkdir()
        # No fallback PATH. Only local utilities and our substitutes can run.
        for name in ("id", "dirname", "mkdir", "rmdir", "od", "stat", "tr", "grep", "awk", "sed", "cat", "chmod"):
            (tools / name).symlink_to(shutil.which(name, path="/usr/bin:/bin"))
        # Both lsof and ss receive the requested port after the last colon of $3.
        listener = 'case " $BUSY " in *" ${3##*:} "*) echo LISTEN;; *) [ "$FAULT" = occupied ] && echo LISTEN;; esac'
        scripts = {
            "docker": 'exec "$MOCK_PY" -I "$MOCK_SCRIPT" --docker "$@"',
            "lsof": listener,
            "ss": listener,
        }
        for name, script in scripts.items():
            (tools / name).write_text("#!/bin/sh\n" + script + "\n")
            (tools / name).chmod(0o700)
        self.env = dict(HOME=str(self.tmp), TMPDIR=str(self.tmp), PATH=str(tools),
                        FAKE_ENGINE=str(self.tmp), MOCK_PY=sys.executable, MOCK_SCRIPT=str(HERE),
                        DOCKER_CONFIG=str(self.tmp / "empty-config"), COMPOSE_FILE="untrusted.yaml",
                        COMPOSE_PROJECT_NAME="elsewhere", COMPOSE_PROFILES="other",
                        ATOMS_UID="0", ATOMS_GID="0", GENERATION_MODE="local", ATOMS_TRIALS="0")

    def state(self):
        return json.loads(self.file.read_text())

    def change(self, **updates):
        self.file.write_text(json.dumps({**self.state(), **updates}))

    def launch(self, *args, ok=False, repo=None, **env):
        calls = self.tmp / "calls"
        calls.write_text("")
        cmd = ["/bin/bash", str((repo or self.repo) / "scripts/try-image.sh"), *args]
        result = subprocess.run(cmd, env={**self.env, **env}, cwd=self.tmp, stdin=subprocess.DEVNULL,
                                capture_output=True, text=True, timeout=20)
        self.assertFalse((self.tmp / "unexpected").exists(), "unexpected mock invocation")
        writes = re.findall(r"(?<!-)\b(up|stop|down|build|pull|rm|prune)\b", calls.read_text())
        expected = [args[0] if args else "up"] if ok else []
        if expected == ["start"]:
            expected = ["up"]
        if env.get("FAULT") == "unhealthy":
            expected = ["up"]
        if expected == ["stop"] and writes and set(writes) == {"stop"}:
            writes = ["stop"]
        with self.subTest(action=args, scenario=env.get("FAULT")):
            self.assertEqual(writes, expected)
            self.assertEqual(result.returncode == 0, ok)
        return result.stdout if ok else result.stderr

    def test_compose_boundary(self):
        content = (self.repo / "compose.image.yaml").read_text()
        self.assertRegex(content, r"(?m)^\s+GENERATION_MODE:\s*['\x22]?disabled['\x22]?\s*$")
        self.assertRegex(content, r"(?m)^\s+ATOMS_TRIALS:\s*['\x22]?1['\x22]?\s*$")
        self.assertRegex(content, r"user:.*ATOMS_UID.*ATOMS_GID")
        self.assertNotRegex(content, r"\.codex|\.ssh|docker\.sock|BRIDGE_SOCKET|agent\.sock|/run/atoms")
        self.assertIn("image_db_data:/var/lib/postgresql/data", content)
        self.assertIn("./.local/pg-password", content)
        self.assertEqual(content.count("ports:"), 1)
        self.assertRegex(content, r"127\.0\.0\.1:.*PORT.*:5173")

    def test_lifecycle(self):
        self.assertIn("127.0.0.1:15173", self.launch(ok=True))
        original = hashlib.sha256(self.pw.read_bytes()).digest()
        self.assertEqual(self.state()["volume"], str(self.repo))
        self.launch("stop", ok=True)
        self.assertFalse(self.state()["running"])
        self.launch("start", ok=True)
        self.assertTrue(self.state()["running"])
        self.launch("down", ok=True)
        self.assertFalse(self.state()["containers"])
        self.assertIn("volume", self.state())
        self.launch(ok=True, PORT="25173", ATOMS_IMAGE_TAG="sha-0123456789ab")
        self.assertEqual(self.state()["port"], "25173")
        self.assertEqual(self.state()["image"], IMAGE + "sha-0123456789ab")
        self.assertEqual(self.state()["volume"], str(self.repo))
        self.assertTrue(original == hashlib.sha256(self.pw.read_bytes()).digest())

    def test_reject_unsafe_invocations(self):
        self.launch("restart")
        self.launch("down", "--volumes")
        for env in (dict(PORT="1"), dict(PORT="65536"), dict(ATOMS_IMAGE_TAG="other/image"),
                    dict(FAULT="remote"), dict(DOCKER_HOST="tcp://host.invalid:1234"),
                    dict(FAULT="images"), dict(FAULT="inventory"), dict(FAULT="occupied")):
            self.launch(**env)
        self.assertFalse(self.pw.exists())

    def test_local_docker_diagnostics(self):
        err = self.launch(DOCKER_HOST="ssh://host.invalid")
        self.assertIn("DOCKER_HOST", err)
        self.assertNotIn("host.invalid", err)
        self.assertEqual((self.tmp / "calls").read_text(), "")
        for fault, message in (("context", "DOCKER_CONTEXT"), ("remote", "本机 Unix 套接字"),
                               ("compose", "Compose v2"), ("daemon", "docker info")):
            with self.subTest(fault=fault):
                err = self.launch(FAULT=fault)
                self.assertIn(message, err)
                self.assertNotRegex(err, r"host\.invalid|mock .* detail")
                self.assertNotIn("config --images", (self.tmp / "calls").read_text())
        (self.tmp / "bin/docker").unlink()
        self.assertIn("找不到 docker 命令", self.launch())
        self.assertFalse(self.pw.parent.exists())

    def test_port_hints(self):
        tag = "sha-0123456789ab"
        (self.tmp / "bin/ss").unlink()
        self.assertIn("PORT=25173 ./scripts/try-image.sh", self.launch(BUSY="15173"))
        (self.tmp / "bin/lsof").rename(self.tmp / "bin/ss")
        for port in ("15173", "25173"):
            err = self.launch(PORT=port, ATOMS_IMAGE_TAG=tag, BUSY="15173 25173")
            self.assertIn(f"端口 {port} 已占用", err)
            self.assertIn(f"ATOMS_IMAGE_TAG={tag} PORT=35173 ./scripts/try-image.sh", err)
        err = self.launch(PORT="35173", BUSY="25173 35173")
        self.assertIn("其他空闲端口", err)
        self.assertNotIn("PORT=", err)
        self.assertFalse(self.pw.exists())
        self.launch(ok=True, DOCKER_HOST="unix:///mock/socket", PORT="25173")
        self.launch("stop", ok=True)
        err = self.launch(PORT="25173", BUSY="25173")
        self.assertIn("备份", err)
        self.assertIn("try-image.sh down", err)
        self.assertNotIn("PORT=", err)

    def test_password_protection(self):
        self.pw.parent.mkdir()
        dummy = self.tmp / "synthetic"
        dummy.write_bytes(b"fixture")
        dummy.chmod(0o600)
        self.pw.symlink_to(dummy)
        self.launch()
        self.pw.unlink()
        os.link(dummy, self.pw)
        self.launch()
        self.pw.unlink()
        self.pw.touch(mode=0o600)
        self.launch()
        self.pw.write_bytes(b"fixture")
        self.pw.chmod(0o644)
        self.launch()
        self.assertTrue(dummy.read_bytes() == self.pw.read_bytes() == b"fixture")

    def test_existing_resources(self):
        for attr, value in (("volume", "foreign"), ("volume", "unlabelled"),
                            ("network", "foreign"), ("reserved", True),
                            ("volume", str(self.repo))):
            self.file.write_text(json.dumps({attr: value}))
            self.launch()
            self.assertFalse(self.pw.exists())

    def test_checkout_isolation_and_retry(self):
        self.launch(FAULT="unhealthy")
        self.launch(ok=True)
        other = self.checkout("another")
        self.launch(repo=other)
        self.launch("down", repo=other)
        self.launch(PORT="25173")
        self.launch(ATOMS_IMAGE_TAG="sha-0123456789ab")
        self.assertFalse((other / ".local/pg-password").exists())
        self.assertTrue(self.state()["running"])

    def test_volume_used_elsewhere(self):
        self.launch(ok=True)
        self.launch("down", ok=True)
        self.change(borrower=True)
        self.launch()

    def test_attachment_boundaries(self):
        self.launch(ok=True)
        self.launch(FAULT="attachments")
        self.change(web_mount=True)
        self.launch()
        self.change(web_mount=False, network_guest=True)
        self.launch()
        self.launch("down")
        self.launch("stop", ok=True)
        self.assertCountEqual(self.state()["stopped"], ["web", "db"])

    def test_foreign_container_identity(self):
        self.launch(ok=True)
        self.change(containers={"db": "/foreign", "web": str(self.repo)})
        self.launch("stop")
        self.launch("down")
        self.assertTrue(self.state()["running"])

    def test_stop_without_regenerating_lost_password(self):
        self.launch(ok=True)
        self.pw.unlink()
        self.launch()
        self.launch("stop", ok=True)
        self.assertCountEqual(self.state()["stopped"], ["web", "db"])
        self.assertEqual(self.state()["volume"], str(self.repo))
        self.assertFalse(self.pw.exists())


if __name__ == "__main__":
    if sys.argv[1:2] == ["--docker"]:
        try:
            docker(sys.argv[2:])
        except Exception:
            (Path(os.environ["FAKE_ENGINE"]) / "unexpected").touch()
            raise
    elif os.geteuid() == 0:
        sys.exit("Run as an ordinary user, like scripts/try-image.sh.")
    else:
        unittest.main(verbosity=2)
