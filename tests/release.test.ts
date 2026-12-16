import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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
  writeFileSync(resolve(cwd, "run"), "#!/bin/sh\n", { mode: 0o755 });
  function commit() {
    git("add", "-f", ".gitignore", "run");
    git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  function archive(base: string) {
    return spawnSync("python3", [resolve("scripts/release.py"), "archive", base], { cwd, env, encoding: "utf8" });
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
  execFileSync("tar", ["-xzf", path, "-C", ".local"], { cwd });
  assert.equal(statSync(resolve(cwd, ".local/run")).mode & 0o111, 0o111);
});

test("rejects tracked private files and embedded credentials", t => {
  const { cwd, git, commit, archive } = fixture(t);
  for (const name of [".env", ".local/runtime", "auth.json", "private.txt", "data.db", "config.txt"]) {
    mkdirSync(resolve(cwd, ".local"), { recursive: true });
    writeFileSync(resolve(cwd, name), name === "config.txt" ? "API_KEY=" + "x".repeat(24) : "fixture");
    git("add", "-f", name);
    const result = archive(commit());
    assert.equal(result.status, 1);
    assert.match(result.stderr, name === "config.txt" ? /blocked potential credential/ : /blocked path/);
    git("rm", "-q", name);
  }
});
