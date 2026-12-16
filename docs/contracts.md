# 模块契约与兼容性

集成负责人维护 `shared/contracts.ts`、`shared/checks.ts`、`shared/limits.ts`、`shared/content.ts` 和此文档。接口变动先由集成分支确认范围和测试，消费方基于同一 Git 提交工作。

## 项目和任务

项目按匿名工作区隔离。类型、长度和枚举以 `shared/contracts.ts` 的 Zod 定义为准。表内路径省略 `/api`。请求体仅接受声明的字段。

| 写入 | 标识与重放 |
|---|---|
| POST /projects | 首次 UUID 建项返回 201。同一工作区的同一 ID 需要当前 prompt 相同且标题匹配。未显式指定标题且已有版本时容许自动命名。匹配重放返回 200。 |
| PATCH /projects/:id | 携带当前 revision。仅接受紧邻前一修订且所有指定字段与当前值相等的重放。 |
| POST /projects/:id/jobs | 首次必须匹配 baseId，revision 传入时也须匹配。相同任务 ID 重放比较 kind、instruction、baseId、plan、selection，不再比较 revision。运行中返回 202，终态返回 200。 |
| PUT /projects/:id/data | 携带生效的 versionId、数据 revision 和 values。仅接受紧邻前一修订且值相等的重放。项目修订和数据修订彼此独立。 |
| POST /projects/:id/versions/:versionId/fork | 复制所选代码时提交新项目 ID、标题、项目 revision、必填的 dataRevision。传 null 不复制数据，传数字复制当前数据并校验修订，0 也需校验。两种修订号都计入重放签名。 |
| POST /projects/:id/versions/:versionId/restore | 提交 baseId。恢复只切换当前版本，保留跨版本共享的数据。 |

每项目至多一个运行任务。任务状态从 running 进入 complete、failed 或 stopped 之一，终态不再变化。生成的版本与对应任务共用 ID。计划和歧义暂停都可进入 complete，但不建版。已受理任务的错误体现在终态和 notes。任务中断不自动重试模型。

`GET /api/projects/:id/jobs/:jobId/events` 以 SSE 发送包含已落库阶段的完整任务快照。事件号为阶段数。允许合并阶段和重连后重复快照，服务端不依赖 Last-Event-ID 做增量回放。终态后关闭事件源并重载工作区，中断可按任务 ID 单独查询。

HTTP 错误体为 `{ code, message }`。400 INVALID_REQUEST 表示请求格式或字段错误，401 SESSION_REQUIRED 表示需先建立工作区，403 BAD_ORIGIN 表示来源不允许，404 NOT_FOUND 覆盖非法路径 UUID 和不可见资源，409 CONFLICT 包括版本或修订冲突，413 TOO_LARGE 为请求体过大，422 INVALID_CODE 表示编辑的代码未过检查，503 UNAVAILABLE 包括服务不可用或生成关闭。

## 在首页临时试用

本机登录模式可以使用这两条接口。纯手动工作区须同时满足 `GENERATION_MODE=disabled` 与 `ATOMS_TRIALS=1`，并通过本机 Host、同源、Cookie 会话和项目归属校验。其健康响应额外包含 `trials:true`，`generation` 仍为 `false`。服务模式忽略此开关。试用接口不改变构建与应用内生成授权，沿用禁止缓存的限制。类型见 [trials.ts](../shared/trials.ts)。原有不带试用记录的副本请求保持兼容。

| 请求 | 语义 |
|---|---|
| GET /projects/examples/:key/preview | 仅限 editorial、repair、cups。可附浏览器本地日期 day，格式 YYYY-MM-DD。返回内置源码、源码指纹、需求、步骤、检查点和独立虚构记录，不读取用户项目 |
| POST /projects/from-example | 传 id 与 key 创建空副本。另传 trial 时须包含 revision 和 values。仅接受当前应用指纹，数据沿用工作区 100 KB JSON 上限。服务端从内置样例取代码，在同一事务创建首版及记录 |

预览框没有同源权限或应用内生成授权。体验过程中表单和存储消息只进入当前内存。保存副本时的请求标识、来源和数据摘要用于幂等判断。相同请求重放返回 200，不同内容复用该标识返回 409。网页无权在复制请求中指定或替换应用源码。确认创建前，取消、关闭及从需求预填都不会保存试用数据。已提交创建请求时，即使网页没有收到响应也可能已经存为项目。请使用原请求编号核对。

## 应用内文本请求

`POST /api/projects/:id/versions/:versionId/content` 使用独立的[内容契约](../shared/content.ts)。工作台提交新 UUID `id`、项目 `revision`、`confirmed:true`、`instruction` 和 `input`，单次等待 JSON `{id,text}`。指令、输入和输出分别最多 600、4000、6000 个 UTF-16 单元，保留空白，拒绝纯空白。重复 ID 在保留期内返回 409，不重放结果。能力关闭为 403，版本或修订冲突为 409，忙碌或限流为 429，服务不可用为 503，超时为 504。

工作区 `contentEnabled` 表示 local 提供方实现了文本生成。新生成版本的 `contentAI` 取决于该版 `architecture.ai` 是否非空，缺省关闭。两者都不能代替本次确认。沙箱接入、取消、容量与 bridge 的 `POST /content` 见[应用内创作协议](runtime-ai.md)。

## 从交付卡准备下一步

1. 真实模型的 build 严格输出要求 suggestions 数组，无建议传 []。接收端兼容旧结果。每项为纯文本 label 与 instruction。标签 1 至 24、需求 1 至 240 个 UTF-16 单元，去除首尾空白。允许空数组，最多两项。计划响应不带建议。缺失、null 或无效的可选建议都不能破坏有效代码。任一项无效时整组降为 null。
2. 版本行以可空 JSONB 保存本次建议，事务和代码一致。版本详情与 workspace.active 返回 suggestions，缺失或 null 表示没有建议。列表摘要、任务事件和用户记录均不携带此字段。手动编辑和新副本不继承建议。恢复时读回原版本对应的建议。
3. 只有当前就绪的版本卡显示建议。点击仅将可编辑文本放入构建输入框，保留已有草稿、避免重复、超过字符限制时拒绝覆盖。禁止自动发起生成，禁止暗中附带过期的选择器。未完成任务、历史回看和未保存状态禁止从建议直接操作。
4. 测试替身只能在测试目录、隔离 schema 和测试服务中使用。禁止在生产环境以测试结果响应真实生成。

## 检查、升级与回滚

Web 与宿主 bridge 必须使用同一 `BRIDGE_PROTOCOL`。协议 2 是旧式检查，3 增加重开步骤，4 增加建议，5 增加 blueprint 和歧义暂停，协议 6 增加应用设计和应用内文本生成，协议 7 通过生成阶段事件区分拟定、设计、实现、核对和修正。套接字 GET /ready 的响应头应含 `X-Atoms-Protocol: 7`。旧的严格解析器会拒绝多余字段，输出新字段时必须同步升级。组件不匹配时健康接口提示 incompatible，协议不符的生成请求由 bridge 在模型调用前返回 426。发布时先检查是否有正在执行的请求。数据库变更优先采用可重复的增量 DDL。已有旧版本缺字段仍可读，应用降级不删除数据库字段。checker 1 为早期检查，checker 2 增加可空的重开观察结果。报告仅存枚举、有限步骤位置、布尔值、修订标识与时间。检查副本不得挂载用户数据。

每个分支通过本模块的自动测试和独立评审，再在集成分支执行全量回归。检查通过也不能代替候选环境的真实生成、数据库重启及回退验证。

## 从一句话到可验证的版本

自协议 5 起，在一次结构化响应中描述用户目标、关键操作、数据规则、可观察验收点、约束和最多两个关键问题。Zod 定义在 shared/intent.ts、shared/contracts.ts。各字段只载自然语言。**不能把建议、验收文字或问题答案当成可执行代码。** 测试过的行为仍需独立报告。用户要求的行为和真实观察结果分开显示。

- 新建、追改和修复都可直接请求 build。需求明确则返回 title、notes、files、scenario、suggestions 和无问题的 blueprint。易于撤销的样式或默认值不触发追问。若不同答案会改变核心操作或必须改为本机可行替代方案，则返回严格的 { title, notes, clarify:true, blueprint }，其中有 1–2 个问题，不能带文件。协议 7 的 bridge 要求模型提供含 architecture 的有效 blueprint，暂停分支须有 files=null、scenario=null、suggestions=[]，再转换为此格式。收到已确认的 plan 后不得再次返回 clarify。不可用的能力应明确说明，禁止将模拟付款或本地记录冒充真实交易。
- 显式 plan 只返回 { title, notes, blueprint }，可有 0–2 个问题。兼容只有 title、notes 的旧计划。buildResponse 校验直建或暂停两种结果，agentPlan 校验显式计划。所有问题必须有 2–3 个不同答案，也允许界面自填。一个使用者可以先编辑计划，选择或补充答案，再主动确认构建。
- jobs 的可空 JSONB 字段 blueprint 和 architecture 与任务终态同事务保存。分列兼容协议 5 的严格解析器，协议 6 读取时再合并。工作区、任务事件和单任务查询可返回它，版本列表不携带。暂停保留原 kind、当前版本和数据，不自动重试，重放规则不变。
- 无运行任务且最后一条任务的 baseId 仍匹配 activeId 时，编辑器才允许确认已完成的 plan 或带问题的 build。项目库结合 latestKind 和 latestNeedsInput 判断「待确认计划」，无问题的显式计划也需确认。「放弃计划」只在本标签页生效，项目库仍可提示待确认。原方案仍适用时可「恢复计划和补充」。
- 首页默认提交 plan。「确认初步方案」弹窗不代选答案。批准前须回答全部保留的问题。「按反馈重拟」在正文改动、已有回答或有反馈时可用，以当前正文、已答内容及反馈作为新 instruction。连续重拟且保留原有范围时，界面也会标出上轮未决问题，仅带问题，不带未经选择的答案。「批准并构建」将可选反馈附在正文和保留问答之后。
- 审阅弹窗和计划卡发起批准或重拟时都带来源任务的 proposalId。服务端持有项目行锁，先处理相同请求 ID 的重放，再检查来源任务仍为该项目最新待确认方案，且与当前生效版本匹配。过期请求返回 409，不创建任务。旧版客户端可省略该字段，缺少此保护。该字段不会传给模型。
- 重新发送失败或停止的任务时附带 retryOf，不能和 proposalId 同时使用。除同 ID 幂等重放外，只允许重试最新失败或停止的任务。项目、基线、任务类型、指令、已批方案和选中元素必须一致。服务端不转发这两个来源标识到模型。
- 对话计划卡要求明确回答保留的问题，底部补充须合入本地正文或清空。调整范围后可移除不适用的问答。选中元素冲突时先移除。两处确认均要求正文非空，最终 plan 不超过 6000 个 UTF-16 单元，不追加旧提纲。用新 ID 提交 build，沿用所确认任务的 instruction、基线和原选中元素。已确认的构建若再次请求暂停则失败。
- 追改时 original 取项目当前需求。current、previousScenario 取生效版本的代码和场景，previousBlueprint 只取同项目同版本 ID 对应任务的无问题目标，否则传 null。不会自动带入待确认方案、其他项目或应用保存的数据。手改和新副本不继承目标，恢复历史版后按恢复的版本取上下文。
- 「目标」的人工勾选与浏览器报告独立。「页面可见 · 交互未测」不能证明操作有效，交互通过也只覆盖所列步骤。重开试写在检查副本间传递数据，实际保存和业务规则按[人工验收办法](intent-acceptance.md)另验。
- 升级或回退前确认无在途任务，按[恢复步骤](recovery.md)保留配套 Web 和 bridge，成对切换并复查健康状态。回退到协议 5 时保留新增表和列。协议 5 支持原有问答，无法展示结构化应用设计或提供应用内生成。依赖新能力的方案等恢复协议 7 后再处理。
