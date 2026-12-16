import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformWithOxc } from "vite";

// Node's native TypeScript loader does not handle JSX or stylesheets.
const file = new URL("../web/src/BuildMilestones.tsx", import.meta.url);
const css = new URL("./build-milestones.css", file);
const { code } = await transformWithOxc(await readFile(file, "utf8"), file.pathname);
const hooks = registerHooks({
  load(url, context, next) {
    if (url === file.href || url === css.href) {
      return { format: "module", source: url === file.href ? code : "", shortCircuit: true };
    }
    return next(url, context);
  },
});
const { BuildMilestones } = await import("../web/src/BuildMilestones.tsx").finally(() => hooks.deregister());

function render(stages: string[]) {
  return renderToStaticMarkup(createElement(BuildMilestones, { stages }));
}

test("empty or unknown events do not imply progress", () => {
  assert.equal(render([]), "");
  assert.equal(render(["unknown"]), "");
  assert.doesNotMatch(render(["design", "unknown"]), /正在|unknown|aria-current/);
});

test("only recorded stages appear and adjacent repeats collapse", () => {
  const html = render(["discovery", "compose", "compose"]);
  assert.match(html, /理解需求.*aria-current="step">正在编写应用/);
  assert.equal(html.match(/<li/g)?.length, 2);
  assert.doesNotMatch(html, /设计|检查|修正|完成|%/);
});

test("a new review after repair becomes the only current step", () => {
  const html = render(["design", "review", "repair", "review"]);
  assert.match(html, /设计方案.*检查应用.*修正问题.*正在检查应用/);
  assert.equal(html.match(/aria-current/g)?.length, 1);
});
