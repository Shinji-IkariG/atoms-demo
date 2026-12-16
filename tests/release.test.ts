import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, type TestContext } from "node:test";

function fixture(t: TestContext) {
  mkdirSync(".local", { recursive: true });
  const cwd = mkdtempSync(resolve(".local/release-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(resolve(cwd, ".gitignore"), ".local/\n.env\n");
  writeFileSync(resolve(cwd, "run.sh"), "#!/bin/sh\n", { mode: 0o755 });
  function commit() {
    git("add", "-f", ".gitignore", "run.sh");
    git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  function archive(base: string, command = "archive") {
    return spawnSync("python3", [resolve("scripts/release.py"), command, base], { cwd, env, encoding: "utf8" });
  }
  return { cwd, git, commit, archive };
}

test("release refuses wrong HEAD and dirty trees", t => {
  const { cwd, git, commit, archive } = fixture(t);
  const head = commit();
  assert.match(archive("0".repeat(40)).stderr, /does not match/);
  writeFileSync(resolve(cwd, "new"), "draft");
  assert.match(archive(head).stderr, /dirty/);
  git("add", "new");
  assert.match(archive(head).stderr, /dirty/);
});

test("repeat archive is identical and preserves executable bits", t => {
  const { cwd, commit, archive } = fixture(t);
  const head = commit();
  const path = resolve(cwd, ".local/release", `atoms-demo-${head}.tar.gz`);
  const first = archive(head);
  assert.equal(first.status, 0, first.stderr);
  const bytes = readFileSync(path);
  rmSync(path);
  const second = archive(head);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(readFileSync(path), bytes);
  const mode = execFileSync("python3", ["-c",
    "import sys, tarfile; print(tarfile.open(sys.argv[1]).getmember('run.sh').mode)", path],
    { cwd, encoding: "utf8" });
  assert.equal(Number(mode), 0o755);
  execFileSync("tar", ["-xzf", path, "-C", ".local"], { cwd });
  assert.equal(statSync(resolve(cwd, ".local/run.sh")).mode & 0o100, 0o100);
});

test("rejects tracked private files and embedded credentials", t => {
  const { cwd, git, commit, archive } = fixture(t);
  for (const name of [".env", ".local/runtime", "auth.json", "private.txt", "data.db",
    "browser-session.json", "storage-state.json", "session.txt", "backup.tgz",
    "schema.sql", "server/export.sql", "dump.SQL", "config.ts"]) {
    mkdirSync(resolve(cwd, "server"), { recursive: true });
    mkdirSync(resolve(cwd, ".local"), { recursive: true });
    const data = name.endsWith(".json") ? JSON.stringify({ cookies: [], origins: [] }) : "fixture";
    writeFileSync(resolve(cwd, name), name === "config.ts" ? "API_KEY=" + "x".repeat(24) : data);
    git("add", "-f", name);
    const result = archive(commit());
    assert.equal(result.status, 1);
    assert.match(result.stderr, name === "config.ts" ? /blocked potential credential/ : /blocked path/);
    git("rm", "-q", name);
  }
});

test("release accepts schema, source and documentation about sessions", t => {
  const { cwd, git, commit, archive } = fixture(t);
  mkdirSync(resolve(cwd, "server"));
  for (const name of ["server/schema.sql", "session.ts", "browser-session.md", "tsconfig.json"]) {
    writeFileSync(resolve(cwd, name), "{}");
    git("add", name);
  }
  const result = archive(commit());
  assert.equal(result.status, 0, result.stderr);
});

test("check and all stop on missing runner or rejected workspace identity", t => {
  const { cwd, git, commit, archive } = fixture(t);
  const head = commit();
  assert.equal(archive(head, "preflight").status, 0);
  for (const command of ["check", "all"]) {
    const result = archive(head, command);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing tracked workspace runner/);
  }
  mkdirSync(resolve(cwd, "scripts"));
  writeFileSync(resolve(cwd, "scripts/workspace.ts"), `
    if (process.argv.slice(2).join(" ") !== "run check") process.exit(2);
    console.error("workspace identity missing");
    process.exit(17);
  `);
  git("add", "scripts/workspace.ts");
  const next = commit();
  for (const command of ["check", "all"]) {
    const result = archive(next, command);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /workspace identity missing/);
    assert.match(result.stdout, /FAIL \(17\)/);
  }
  assert.equal(existsSync(resolve(cwd, ".local/release")), false);
});

test("all still verifies archive contents after workspace success", t => {
  const { cwd, git, commit, archive } = fixture(t);
  mkdirSync(resolve(cwd, "scripts"));
  writeFileSync(resolve(cwd, "scripts/workspace.ts"), 'console.log("ran workspace check")');
  writeFileSync(resolve(cwd, "config.ts"), "API_KEY=" + "x".repeat(24));
  git("add", "scripts/workspace.ts", "config.ts");
  const result = archive(commit(), "all");
  assert.match(result.stdout, /ran workspace check/);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /blocked potential credential/);
});
