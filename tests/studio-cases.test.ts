import assert from "node:assert/strict";
import test from "node:test";
import { studioCases } from "./fixtures/studio-cases.ts";

test("十个场景各有独立的获批范围和正反验收项", () => {
  assert.equal(studioCases.length, 10);
  for (const key of ["label", "approved", "must", "exclude"] as const) {
    assert.equal(new Set(studioCases.map(c => JSON.stringify(c[key]))).size, 10, key);
  }
  for (const { label, input, approved, must, exclude } of studioCases) {
    assert.ok(must.length >= 2 && exclude.length >= 2, label);
    const checks = [...must, ...exclude].map(item => item.trim());
    assert.ok([label, input, approved, ...checks].every(value => value.trim()), label);
    assert.equal(new Set(checks).size, checks.length, label);
  }
});

function scenario(label: string, fit: boolean) {
  const entry = studioCases.find(c => c.label === label);
  assert.ok(entry, label);
  assert.equal(entry.fit, fit, label);
  return entry;
}

test("相同需求按获批范围区分完整平台、撤回模块和单篇工具", () => {
  const full = scenario("多品牌内容运营", true);
  const reduced = scenario("撤回排期与监测", true);
  const personal = scenario("个人单篇工具", false);
  assert.equal(full.input, reduced.input);
  assert.equal(full.input, personal.input);
  for (const feature of ["待办", "提及"]) {
    assert.ok(full.must.some(item => item.includes(feature)));
    assert.ok(reduced.exclude.some(item => item.includes(feature)));
    assert.ok(!reduced.must.some(item => item.includes(feature)));
  }
  assert.ok(personal.exclude.includes("品牌切换"));
});

test("验收覆盖跨模块状态变化、授权和历史保留", () => {
  const checks = scenario("多品牌内容运营", true).must.join(" ");
  assert.match(checks, /隔离/);
  assert.match(checks, /逐次确认.*采纳前/);
  assert.match(checks, /改期.*完成/);
  assert.match(scenario("课程运营", true).must.join(" "), /完成试讲.*仍待办/);
  const manual = scenario("展览编辑明确禁用 AI", true);
  assert.ok(manual.exclude.includes("AI 入口") && manual.exclude.includes("模型请求"));
  const upgrade = scenario("内容库历史升级", true).must.join(" ");
  assert.match(upgrade, /旧稿.*状态不变/);
  assert.match(upgrade, /改稿.*快照/);
});

test("通用运营、语言限制与不可替代的媒体要求各有独立验收", () => {
  assert.match(scenario("活动登记候补平台", false).must.join(" "), /首位递补/);
  assert.match(scenario("店铺管理", false).must.join(" "), /库存减少/);
  const english = scenario("English newsroom", false);
  assert.doesNotMatch(english.input + english.approved, /\p{Script=Han}/u);
  const video = scenario("真实视频拒绝替代", false);
  assert.match(video.approved, /MP4.*明确拒绝/);
  assert.match(video.must.join(" "), /暂停/);
});
