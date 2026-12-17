# 模型怎样选择实现并交付一个版本

[English](agent-loop.en.md) · [实际操作](creator-walkthrough.md#从需求开始做一版) · [服务边界](architecture.md) · [接口契约](contracts.md)

用一个需求追踪执行过程。用户想「按品牌维护文章和视频脚本，审核后进入本地日历」，随后补充「建议渠道只保留简报和网站」。核对方案有没有保留两种稿件、审核、日历和新的渠道列表。首页体验卡直接加载内置示例，不经过下图的模型生成流程。

```mermaid
flowchart TD
    I["输入需求"] -->|先看方案| P["plan · 拟定方案"]
    P --> U["用户核对正文、问题和反馈"]
    U -->|按反馈重拟| P
    U -->|批准并构建| B["build · 根据当前范围构建"]
    I -->|直接构建| B
    B -->|直建遇到关键歧义| U
    B --> R{"能用已有组件表达吗"}
    R -->|配置覆盖需求| S["本地组合组件"]
    R -->|其他情况| C["定制源码或局部补丁"]
    C -->|按需| M["模型复核与受限修订"]
    C -->|无需复核| V["Web 校验代码和能力声明"]
    M --> V
    S --> V
    B -->|批准后仍有执行冲突| F["本轮失败，保留原版本"]
    F -->|用户调整范围后重新拟定| P
    V -->|通过| D["事务保存版本"]
    D --> T["浏览器隔离检查与人工试用"]
    T -->|用户发送追改| B
```

## 用户究竟批准了什么

1. 启用生成后，首页「构建」默认先提交 `plan`。「先看方案」产出结构化方案 `blueprint`，列出目标、分工、操作、数据和验收，最多问两个关键问题。复杂需求有遗漏，或模型判断一次操作会联动多条记录时，可再复核一次方案。复核若擅自删改未决问题或选项，保留初稿。[规划逻辑](../bridge/product-design.ts)
2. 「按反馈重拟」用当前保留的正文、已答内容与反馈新建计划任务。最新明确修改优先于早期假设。批准前须答完保留的问题。也可带着反馈直接「批准并构建」，将最终正文和回答作为 `plan` 交给新的 `build` 任务。「直接构建」遇到关键歧义可暂停提问。计划或提问完成都不产生代码版本。[确认界面](../web/src/ProposalReview.tsx) · [反馈正文](../web/src/revision.ts) · [模型输入](../bridge/prompt.ts)
3. 当前界面随批准或重拟发送 `proposalId`。服务端在项目锁内核对最新方案和基线，旧方案返回 409。相同任务 ID 和请求内容重放可读回原任务。追改使用当前项目需求、当轮指令、选中元素、生效版本的源码和可用的上版方案与场景。已保存的应用记录不会自动附上，写入需求或源码的内容可能发给模型。[任务入库](../server/database.ts)

**复核中能看到什么？** 当首轮结果通过校验且需要复核时，工作区展示只读目标和预计模块。初稿不能用来批准构建。若复核调整了范围，以随后打开的正式方案为准。这份摘要取自已有响应，不增加模型调用。一步完成的计划可直接进入确认。

**怎样保留后来做出的决定？** 假设原需求里有排行榜，审批时删掉了它。接下来只要求改颜色时，模型会参考当前源码和仍适用的方案限制，避免根据最早的需求重新加入排行榜。若用户明确要求恢复排行榜，本轮变更优先。这是生成指引，仍需在应用里检查结果。

**遇到执行限制。** 如果用户坚持「必须真实向远端系统提交申请」，但方案写明「无法向远端系统提交申请」，[范围检查](../bridge/execution-limits.ts)可在尚无其他追问的计划中补问，或让直建暂停。用户可以明确选择本地准备、手工执行，或移除无法执行的动作。若批准后的构建仍返回澄清，[Web 会把本轮记为失败](../server/provider.ts)，保留原方案和当前版本。需要用户调整范围并重新拟定。检查依赖文字和已知的限制，无法穷尽所有表达。

## 怎样选择实现

[任务执行器](../server/runner.ts)通过私有 Unix 套接字调用宿主 [bridge](../bridge/main.ts)。[协议 7](../server/provider.ts) 在这条连接上用 NDJSON 返回阶段与结果。一次 `/generate` 内可以有多次 [Codex SDK 调用](../bridge/sdk.ts)。每次创建新线程，在临时目录使用只读沙箱和指定的输出结构，禁用工具执行与网页搜索。模型返回结构化文本，工作区负责校验、保存与运行预览。

| 路径 | 触发条件与实际工作 |
| --- | --- |
| [组件组合](../bridge/studio/selection.ts) | 新项目须有获批方案，未点选元素，且范围符合多体裁内容创作。模型提出配置，代码[核对体裁、渠道、日历等约束](../bridge/studio/coverage.ts)。不完整时最多纠正一次。渠道校验针对建议列表，实际表单允许手填其他渠道。合适的配置由[本地编译器](../bridge/studio/compile.ts)生成 HTML、CSS 和 JavaScript。分镜预演和手动排期不生成视频文件，也不对外发布。 |
| [定制实现](../bridge/product.ts) | 单一工具、一般业务应用、点选修改、超出组件能力或选型失败时走源码路径。已有组合须能重现为当前或已知历史实现，才可重新组合。其余追改若三份代码合计超过 28,000 个 UTF-16 单元，模型返回受限的查找替换补丁，否则请求完整源码。 |

**联动操作怎样复核。** 即使只有一个页面，调拨也要核对两边。甲仓有 8 件、乙仓有 2 件，从甲调 3 件到乙后应各有 5 件。同一操作重试不应再扣，库存不足时两边都应保持原数。[方案复核](../tests/linked-plan-scope.test.ts)会要求写清这些验收条件。

[首次定制构建](../tests/effect-assessment.test.ts)会独立判断是否需要联动复核。模型若识别出一次操作还会改变另一笔记录、余额、占用或排队顺序，会再检查源码中两边的标识、数值和[失败路径](../tests/critic-linked-proof.test.ts)。判断可能遗漏，时间和调用次数也有限。请在成品中亲自试成功、重复提交和失败三种情况。单条编辑或只读导出通常不触发这项复核。[其他一致性规则](../bridge/product-depth.ts)和追改复核另行判断。

## 哪些结果还需要人确认

- **模型复核**。部分复杂定制和大文件补丁会用新线程对照批准内容、源码和[静态证据](../bridge/quality-review.ts)查缺口。可用初稿若有必改项，只有预算足够修订和复查才尝试一轮。补丁还要通过[结构保护](../bridge/verified-repair.ts)。必改项须消失或严格减少，不接受新增或降级掩盖的问题。复核不足时保留可用初稿并提示。初稿未通过校验时，必要修复通过后若复核超时，可带明确提醒交付。没有有效代码就不建版。
- **可复现的边界**。每个生成任务共用最多五次 SDK 调用。[固定用例](../tests/review-call-budget.test.ts)让模型配置连续两次漏掉日历，接着定制生成、复核，已用四次。剩一次无法同时修订和复查，因此保留通过代码校验的初稿并列出缺口。界面上的 `review` 也可能只是本地校验。[浏览器的 SSE 连接](../server/api.ts)传输已保存的任务快照，阶段数不能用来计算调用次数。[时间与取消规则](quality/budgets.md)
- **实际运行**。Web [校验](../server/validate.ts)文件、资源、脚本语法和声明的 AI 调用。生成版本、当前指针和任务终态一起提交。之后[浏览器检查](../web/src/useChecks.ts)在空数据副本检查桌面与手机，按可用场景执行操作。符合重开条件时，把合成试写数据传给新副本，核对读取、显示和原键留存。仍应实际创建两个品牌的同名稿件，换渠道、改期、重开，核对彼此记录。[人工验收](intent-acceptance.md)

## 成品内的 AI 和数据

勾选「只用本地逻辑，不启用应用内 AI」后，这项限制优先于正文、回答和反馈中启用 AI 的要求。按反馈重拟会带上要求。要在新方案中保留这项限制，请再次勾选。[原样重发](../tests/browser/manual-explicit-lock.spec.ts)失败或停止的构建会保留限制。不勾选不会自动启用 AI，服务端仍会[核对可识别的批准内容](../server/approved-mode.ts)，自由改写可能使判断失效。

在 `local` 模式追改不含应用内 AI 的版本时，[新增这项能力需要确认](../server/runner.ts)。直接追改可能先返回待确认方案，上版仍可用。若已明确要求关闭 AI，或已提交最终方案却无法核实新增 AI 的授权，仍含 AI 的生成结果会被拒绝。

只有 `local` 模式下支持应用内 AI 的生效版本能申请生成文字。切到 `service` 后，依赖应用内 AI 的旧方案请改用手动输入并重拟，[受限的失败任务](../tests/browser/service-blocked-resend.spec.ts)不能直接重发。构建授权与发送内容分开。用户逐次确认后，Web 核对归属、版本、修订和并发，再调用 [`/content`](../server/content.ts)。结果不创建代码版本。自动检查、历史预览和离线 HTML 不调用真实模型。[运行时协议](runtime-ai.md)

`appStore.set` 返回 `true` 只表示[沙箱](../shared/sandbox.html)接受了操作。[在线项目](../web/src/useAppData.ts)按数据修订号提交，服务器确认后显示「数据已保存」。[离线 HTML](../web/src/export.ts)的页脚只统计本次打开期间浏览器成功写入的次数。生效版本首次载入已有数据时，在用户操作前会阻止覆盖旧键。各版本共享项目数据，恢复只换代码。原文或生成结果若被应用保存，也会进入这份数据。[冲突、导出与恢复](data-and-versions.md)

## 不调用模型怎样复现

在独立源码目录使用 Node.js 24.14+ 和 pnpm 10.34.10。先运行固定输入测试，检查方案复核、渠道约束、短句中的一致性要求、修订预算和控件绑定。

```sh
pnpm install --frozen-lockfile
node --test \
  tests/plan-reflection.test.ts \
  tests/effect-plan.test.ts \
  tests/effect-assessment.test.ts \
  tests/critic-linked-proof.test.ts \
  tests/channel-requirement.test.ts \
  tests/agent-quality-budget.test.ts \
  tests/review-call-budget.test.ts \
  tests/repair-existing-flow.test.ts
```

下面的[执行冲突测试](../tests/unsupported-approval.test.ts)与浏览器用例需要[独立 PostgreSQL 17](self-host.md#本机-postgresql)，角色须能创建临时测试 schema。先核对批准前的选择和批准后失败时版本不变，再用 Chrome 和空闲端口 5179 做浏览器测试。[测试服务](../tests/support/serve.ts)默认使用固定响应，[Playwright](../playwright.config.ts)跑桌面和手机。核对批准附带反馈、旧方案冲突、逐笔内容确认和取消版本恢复。这些用例不能衡量真实模型的生成质量。

```sh
node --test tests/unsupported-approval.test.ts tests/manual-only-approval.test.ts tests/service-original-plan.test.ts
pnpm build
pnpm exec playwright test \
  tests/browser/proposal-first.spec.ts \
  tests/browser/approval-latest.spec.ts \
  tests/browser/plan-local-control.spec.ts \
  tests/browser/manual-explicit-lock.spec.ts \
  tests/browser/service-blocked-resend.spec.ts \
  tests/browser/leave-draft-form.spec.ts \
  tests/browser/standalone-draft-guard.spec.ts \
  tests/browser/content-consent.spec.ts \
  tests/browser/version-recovery-context.spec.ts
```
