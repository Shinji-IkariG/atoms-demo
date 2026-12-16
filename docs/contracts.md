# 模块契约与兼容性

集成负责人维护 `shared/contracts.ts`、`shared/checks.ts`、`shared/limits.ts` 和此文档。接口变动先由集成分支确认范围和测试，消费方基于同一 Git 提交工作。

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

每项目至多一个运行任务。任务状态从 running 进入 complete、failed 或 stopped 之一，终态不再变化。写代码任务和生成的版本共用 ID，计划不会建版。已受理任务的错误体现在终态和 notes。任务中断不自动重试模型。

`GET /api/projects/:id/jobs/:jobId/events` 以 SSE 发送包含已落库阶段的完整任务快照。事件号为阶段数。允许合并阶段和重连后重复快照，服务端不依赖 Last-Event-ID 做增量回放。终态后关闭事件源并重载工作区，中断可按任务 ID 单独查询。

HTTP 错误体为 `{ code, message }`。400 INVALID_REQUEST 表示请求格式或字段错误，401 SESSION_REQUIRED 表示需先建立工作区，403 BAD_ORIGIN 表示来源不允许，404 NOT_FOUND 覆盖非法路径 UUID 和不可见资源，409 CONFLICT 包括版本或修订冲突，413 TOO_LARGE 为请求体过大，422 INVALID_CODE 表示编辑的代码未过检查，503 UNAVAILABLE 包括服务不可用或生成关闭。

## 从交付卡准备下一步

1. 真实模型的 build 严格输出要求 suggestions 数组，无建议传 []。接收端兼容旧结果。每项为纯文本 label 与 instruction。标签 1 至 24、需求 1 至 240 个 UTF-16 单元，去除首尾空白。允许空数组，最多两项。计划响应沿用原结构。缺失、null 或无效的可选建议都不能破坏有效代码。任一项无效时整组降为 null。
2. 版本行以可空 JSONB 保存本次建议，事务和代码一致。版本详情与 workspace.active 返回 suggestions，缺失或 null 表示没有建议。列表摘要、任务事件和用户记录均不携带此字段。手动编辑和新副本不继承建议。恢复时读回原版本对应的建议。
3. 只有当前就绪的版本卡显示建议。点击仅将可编辑文本放入构建输入框，保留已有草稿、避免重复、超过字符限制时拒绝覆盖。禁止自动发起生成，禁止暗中附带过期的选择器。未完成任务、历史回看和未保存状态禁止从建议直接操作。
4. 测试替身只能在测试目录、隔离 schema 和测试服务中使用。禁止在生产环境以测试结果响应真实生成。

## 检查、升级与回滚

Web 与宿主 bridge 必须使用同一 `BRIDGE_PROTOCOL`。协议 2 是旧式检查，3 增加重开步骤，4 增加建议。旧的严格解析器会拒绝多余字段，输出新字段时必须同步升级。组件不匹配时健康接口提示 incompatible，协议不符的生成请求由 bridge 在模型调用前返回 426。发布时先检查是否有正在执行的请求。数据库变更优先采用可重复的增量 DDL。已有旧版本缺字段仍可读，应用降级不删除数据库字段。checker 1 为早期检查，checker 2 增加可空的重开观察结果。报告仅存枚举、有限步骤位置、布尔值、修订标识与时间。检查副本不得挂载用户数据。

每个分支通过本模块的自动测试和独立评审，再在集成分支执行全量回归。检查通过也不能代替候选环境的真实生成、数据库重启及回退验证。

## 从一句话到可验证的版本

协议 5 在一次结构化响应中描述用户目标、关键操作、数据规则、可观察验收点、约束和最多两个关键问题。Zod 定义在 shared/intent.ts、shared/contracts.ts。各字段只载自然语言。**不能把建议、验收文字或问题答案当成可执行代码。** 测试过的行为仍需独立报告。用户要求的行为和真实观察结果分开显示。

- 新建、追改和修复都可直接请求 build。需求明确则返回 title、notes、files、scenario、suggestions 和无问题的 blueprint。易于撤销的样式或默认值不触发追问。若不同答案会改变核心操作或必须改为本机可行替代方案，则返回严格的 { title, notes, clarify:true, blueprint }，其中有 1–2 个问题，不能带文件。bridge 负责把模型的空文件分支转换为此格式。收到已确认的 plan 后不得再次返回 clarify。不可用的能力应明确说明，禁止将模拟付款或本地记录冒充真实交易。
- 显式 plan 只返回 { title, notes, blueprint }，可有 0–2 个问题。兼容只有 title、notes 的旧计划。buildResponse 校验直建或暂停两种结果，agentPlan 校验显式计划。所有问题必须有 2–3 个不同答案，也允许界面自填。一个使用者可以先编辑计划，选择或补充答案，再主动确认构建。
- 在 jobs 上以可空 JSONB blueprint 与同一次终态事务保存。已完成的 plan 或带问题的 build 由 isProposal 判断为待确认，无新版本、无隐式重试，保留之前的代码、项目状态和数据。任务 kind 仍是用户原请求，重放规则不变。项目列表 latestNeedsInput 为可选布尔，提示最后的待确认问题。工作区、任务事件和任务查询可携带该任务的 blueprint。版本列表、其他工作区不可见。手动代码修改、复制项目不伪造目标。
- 明确确认后，使用新任务 ID、原 instruction、基线和原选中元素，plan 字段只携带**用户看到的最终文字**与明确答案。先前问题与模型生成的旧计划不得覆盖最后修订。待确认时从底部补充应留在本地，不能绕过确认。已生成应用的追改仅参考当前 version ID 对应任务无问题的 previousBlueprint 及代码和上一场景。跨项目、未确认方案、用户保存的业务数据均不能进入生成上下文。
- 真实模式的 bridge、Web 配套升级。旧机可以忽略新增列，旧版本不会显示新问题，切回新版后再继续未确认计划。自动化验收用隔离模拟生成，真实多领域验收另行记录。
