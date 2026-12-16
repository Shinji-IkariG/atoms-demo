# 组合式内容运营能力

[实现选择](agent-loop.md) · [应用内创作](runtime-ai.md) · [保存与恢复](data-and-versions.md)

组合式工作台面向简体中文的多体裁创作、保存和运营。新建时，模型根据已批准的范围提出配置，[选型逻辑](../bridge/studio/selection.ts)核对所需能力。[编译器](../bridge/studio/compile.ts)从固定清单选取模块。配置不能指定文件路径。单一工具、纯排期或组件无法表达的需求可走定制实现。涉及无法执行的外部操作时，应先与用户明确调整范围。

## 接口

[配置契约](../bridge/studio/spec.ts)定义 `title`、`subtitle`、`entity`、`focus`、`topics`、`channels`、`formats`、`ai`、`calendar`、`insights` 和 `accent`。传入 `s.cfg` 时另加 `topicsDesk`。`entity` 是客户的称谓，如品牌。`focus` 是业务目标。`topics` 是建议方向，用户保存的选题另存于 `s.db.topics`。

- `formats` 每项含 `id`、`label`、`hint`、`instruction`，支持 `article`、`graphic`、`script`、`video`、`campaign`、`social`。`s.fmt(id)` 对缺省 ID 返回首项，对已停用的 ID 保留原标识并显示停用提示。
- `channels` 提供目标渠道建议和排期快捷项。[渠道校验](../bridge/studio/channel-requirement.ts)会核对明确限定的配置列表。创作和排期表单仍允许手工输入其他渠道。
- `topicsDesk`、`calendar`、`insights` 分别启用选题库、营销日历和提及观察。`ai` 启用申请文本的组件，每笔请求仍需工作区确认。

### 数据与关联

[挂载逻辑](../bridge/studio/mount.js)从 `appStore` 的 `editorialWorkspace1` 键读取快照。`s.db` 包含 `brands`、`topics`、`docs`、`tasks`、`signals` 和当前档案 ID `active`。老快照缺少 `topics` 时补空数组。`s.brand` 是当前档案或 `null`。`s.docs`、`s.tasks`、`s.signals` 已按当前 `brandId` 过滤。读取 `s.db.topics` 和解析引用时仍须校验所属档案。

| 集合 | 字段和读写约定 |
| --- | --- |
| [brands](../bridge/studio/brands.js) | `id, name, audience, facts, voice, updated`。档案 ID 冲突时停止写入。 |
| [topics](../bridge/studio/topics.js) | `id, brandId, question, intent, answer, evidence, updated`。可带入多篇稿件。 |
| [docs](../bridge/studio/compose.js) | `id, brandId, format, title, brief, text, channel, status, updated`。状态为 `draft` 或 `approved`。可带 `topicId`、`signalId`、`parentId`、`privateDraft`。`s.targetChannel(doc)` 优先用独立字段，旧稿从需求中读取「目标渠道」。 |
| [tasks](../bridge/studio/calendar.js) | `id, brandId, docId, title, text, format, channel, at, status, updated`。排期保存已审核稿件的快照。改期只更新安排，状态为 `planned` 或 `done`。可带 `markedDoneAt` 和 `execution`，后者保留结果、执行时间、原计划时间、原渠道与更新时间。 |
| [signals](../bridge/studio/insights.js) | `id, brandId, question, source, note, date, mentioned`。`mentioned` 是布尔值。观察来自手工录入，不能据此推断实时排名。 |

标识用 `s.uid()`，更新时间取 `Date.now()`。设备本地日期格式为 `YYYY-MM-DD`，排期使用 `YYYY-MM-DDTHH:mm`。按只读方式使用原快照，复制并保留其他记录后调用 `s.commit(nextDb, successText)`。返回 `false` 时保留输入，返回 `true` 表示本地接受写入，调用方可清除脏标记，再 `s.go` 或 `s.refresh()`。在线保存仍须等待工作区确认。整个项目的 JSON 数据上限为 100,000 字节，见[共享约束](../shared/contracts.ts)。

### 页面与交互

`s.go(page, params)` 在有未保存编辑时先征求确认。缺少档案时，除 `overview` 和 `brands` 外的页面先显示新建提示。常用参数如下。

- `brands` 用 `brandId` 编辑，`create: true` 新建。`topics` 支持 `topicId`、`edit` 和 `create`。
- `compose` 用 `docId` 打开旧稿，用 `parentId` 衍生新稿，可预填 `format, brief, title, text` 或带入选题、观察引用。[内容库](../bridge/studio/library.js) `library` 用 `docId` 查看详情。
- `calendar` 用 `date` 定位、`docId` 新增排期、`taskId` 改期、`resultId` 登记执行结果。`insights` 用 `signalId` 定位观察。

页面模块使用普通函数 `function NAME(s)`，只向 `s.main` 追加 DOM。宿主重绘前清空内容，模块样式限定在 `.st-NAME` 内。使用 `s.el` 创建节点，`s.btn`、`s.field` 和 `s.empty` 提供按钮、标签和空态。文本作为文本节点写入，事件用监听器绑定。不要插入用户 HTML、执行动态代码、挂全局监听器、导入外部依赖或发起网络请求。控件要有具体标签，并在 320 像素宽度检查操作可达性。

`s.page` 和 `s.params` 标记当前页。`s.refresh()` 重绘，`s.markDirty(boolean)` 标记未保存内容，`s.live()` 检查渲染是否有效，`s.onLeave(fn)` 清理资源。`s.notify`、`s.confirm`、`s.share` 分别给出提示、页内确认和手工复制框。`s.today()` 返回本地日期。

### 预览与候选稿

[`s.media(formatId, title, text)`](../bridge/studio/media.js)从纯文本生成预览。脚本或分镜可每行写「镜头 1｜4秒｜画面：门口｜口播：你好」。单镜支持 1 至 600 整秒，时长无效或缺失时按字数估算并标记预计。离开页面停止播放。图文和分镜只在本地预演，日历不自动发布。

[`s.assist({format, source, accept, revision, busy})`](../bridge/studio/assist.js)核对当前素材和编辑修订，发送前逐次确认。返回内容先进入独立候选稿，由用户采纳后才交给 `accept`。采纳与保存分开。请求期间和未处理候选稿会影响可用操作。未启用时保留手写路径。HTML、CSS 和 JavaScript 合计不超过 [160,000 个 UTF-16 单元](../shared/limits.ts)。
