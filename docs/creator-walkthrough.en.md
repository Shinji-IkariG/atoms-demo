# Try an existing app

[English README](../README.md) · [简体中文](creator-walkthrough.md)

The [prebuilt image](self-host.en.md#image-install) and [manual mode](self-host.en.md#without-ai) require no model credentials. Local Codex mode (`local`) also includes examples. API key mode (`service`) does not.

<a id="examples"></a>

## Choose a starting point

[See the home screen with AI off](images/manual-home.png). Under **体验应用**, three cards open temporary trials. **空白副本（6）** opens the app picker.

- **Try sample data.** Under 体验应用, open 品牌 GEO 工作台, 社区维修站 or 陶杯验收簿. This temporary trial has AI disabled. Save records in the app, then choose **Save as project** (保存为项目) → **Create and open** (创建并打开). The copy includes sample records and saved changes. Unsubmitted input stays behind.
- **Reuse a prompt.** **Requirements and plan** (需求与方案) shows the prompt, workflow and acceptance criteria. Choose 填入首页 or 追加到首页草稿 to take just the prompt back to the home page. If you made changes, the app asks before discarding them. To keep your records, save a project first. **Save draft** (存为草稿) keeps it without generating an app.
- **Start empty.** Choose **空白副本（6）** (Blank copies), then pick an app under **从空白副本开始**. A new project contains no sample or original records. If prompted to retry a previous request, check the existing copy first.

| App | Try it by hand |
| --- | --- |
| Brand GEO workspace (品牌GEO创作工作台) | Add a brand and topic, write a post, approve it and put it on the calendar. |
| Community repair desk (社区维修站) | Log a fault, assign it, submit a result and accept it or request more work. |
| Community event writer (社区活动文案台) | Save a title and an invitation of up to 100 characters. Reopen the draft and edit it. |
| Manual Q&A (说明书问答) | Write an answer using a manual excerpt. The text lasts only for the current page. |
| Pottery inspection (陶杯验收簿) | Enter a cup ID and capacity, correct the value, review the verdict and confirm before saving. |
| Editorial calendar (发稿清单) | Add two entries on the same date, search by title and refresh to check the records. |

### What a saved version changes

Code versions share one set of project records. The screenshot shows an empty editorial calendar populated with three fictional entries. After editing `style.css` to make the desktop form more compact and saving version 2, reopening the project still shows the three titles and dates.

![Version 2 of the calendar in manual mode. The layout changed and all three entries are still sorted by date.](images/manual-version.png)

<a id="manual-edit"></a>

## Edit a title and restore a version

The recording and screenshot show an earlier interface. Follow the steps below for current controls. The recording starts with a search in an offline file, then switches to a separate workspace copy for manual edits. They do not share records.

![A title search in the offline calendar. In the workspace, the title is edited, a third entry is added and the original title is restored. All three entries remain.](images/walkthrough.gif)

### Try the offline file

Download the [standalone calendar](../examples/editorial-calendar.html) from GitHub and open it in a browser. Enter two titles containing 封面 and an earlier entry named 春季特刊. Search for 封面 to see two results.

### Change a workspace copy

From home, choose **空白副本（6）** → **发稿清单** (editorial calendar). Offline records stay separate. On phones, **Workspace** (工作区) contains preview and code. Selecting an element opens its controls under 记录 or 对话.

1. Add **B 版封面** then **A 版封面**, both dated April 8, 2027. This example keeps insertion order for equal dates, so B appears first.
2. Click **Select element** (点选元素) in preview, then the title. Choose **Edit this text** (修改这段文字) and enter **春季刊 · 发稿清单**. Choose **Stage text** (暂存文字到代码) → **Save version** (保存版本) in Code. Check the new title in preview.
3. Add **春季特刊** for April 2, 2027. It should appear first. Search for 封面 to see two results. Clear the search, wait for the save, verify all three entries under **Data** (数据) and refresh.
4. Open **Checks** (检查) → **Run again** (重新检查). Review the steps that ran in an isolated preview. Checks never call AI or change your records. Verify sorting, search and the three entries yourself after reopening.
5. Open **Version history** (版本历史) → 版本 1. Historical previews discard edits. Click **Restore this version** (恢复此版), **Export current data** (导出当前数据) and **Confirm** (确认恢复). Expect the original title with all three records. Restoring switches code only. Older code may not recognize newer fields.

![Earlier interface. The manually edited title is 春季刊 · 发稿清单. Cover B still appears before cover A. The sorting request at bottom left has not been sent.](images/workspace.png)

Only the title changed in version 2. Entries for the same date still follow insertion order. In the [AI exercise](#build), you can add alphabetical order to the plan.

<a id="data-and-checks"></a>

### Keep the code and records

[Practice saving a project, resolving edits from two tabs and checking version compatibility](data-and-versions.en.md)

- **Open app** (打开应用, or 打开 on phones) opens the online project in a new tab. Use 返回编辑 to return. All versions share its saved data.
- **Save before leaving.** In the workspace preview or separate online tab, enter a sample title and try to reload the page or leave before saving. If prompted, stay on the page, add the date, save and wait for 数据已保存. Searching and filtering alone usually cause no warning. The warning depends on form detection and browser support. It never saves your input.
- **Export JSON** (数据 → 导出 JSON) downloads the latest server records. If saving reveals a conflict with another tab, download your local copy first with 下载暂存 (下载最新数据 for memory-only changes). Check the file before choosing 放弃并重载, which discards local changes.
- **Download app** (下载应用) exports standalone HTML including unsaved code edits, without project data, online sessions or AI access. The browser stores new records by version. Moving the file, switching browsers or clearing browser data can make records inaccessible. The source ZIP contains only code fragments.
- **Edit offline in one tab.** After submitting, wait for the footer to confirm the local write. If saving fails, keep the tab open and [back up or retry the last save](data-and-versions.en.md#offline-save). Copy unfinished text separately.
- **New copy** (版本历史 → 新建副本) starts an independent project with the chosen code and original prompt. Check 复制当前已保存的应用数据 to include the latest saved records.

<a id="build"></a>

## Build your own version

[Connect AI](../README.md#connect-ai-first). Planning, revisions, builds and follow-up changes use your model allowance. Try this sample prompt.

> Build an editorial calendar with a title and date for each entry. Sort by date, let me search by title, and keep entries when I reopen the app.

1. On the home page, enter the prompt. Choose **Preview plan** (先看方案), expand 查看或修改方案全文 and answer any questions.
2. In **Feedback** (方案反馈), request alphabetical order for equal dates. With a local Codex login, try **Use local logic only** (只用本地逻辑，不启用应用内 AI). Choose **Revise** (按反馈重拟). The request includes that preference. Review the new plan, answer remaining questions and check the box again to keep in-app AI off.
3. Choose **Approve and build** (批准并构建). You can include feedback directly. To edit steps or checks, dismiss the dialog and use the chat card. Both share the checkbox. Remove obsolete questions if the scope changed and answer the rest. Merge extra feedback with 补充到计划 or clear it before **Confirm build** (确认构建).
4. Toggle **Follow agent** (跟随智能体) to track progress. To request a “this week” filter later, click **Add to queue** (加入待发送). Edit, reorder or remove up to five pending items in this tab. Review the result, then send each manually.

**While you wait.** If a plan enters review, expand 预计模块 to check the proposed modules. Wait for the full plan before approval. If you lose the connection after submitting, reconnect in the same tab and check the project list first. To retry the same request, keep the original mode and style. When tab storage is available the workspace can reuse the pending project and job IDs. Clearing site data or changing browsers removes that recovery path.

If the site asks for verification again, leave the current tab open. Choose **Verify in a new tab** (在新标签页验证), sign in, then return to the original tab. It checks the existing job when it regains focus. Choose **Retry** (重试) if progress is still paused. Neither action resubmits the job. If the site says access is unavailable, check with its operator.

After revising in the same tab, expand 查看本轮修改意见 in the dialog. If the tab retained your previous feedback, choose 沿用上轮反馈 to append it to the current text. This only copies text. Review your answers and checkbox setting before sending.

**Build directly** (直接构建) skips the plan preview but may pause for questions. The checkbox overrides conflicting plan text, answers and feedback. **Resend** (重新发送) after a failed or stopped build retains the approved restriction. Revisions, builds and resends can still use your model allowance.

API key mode hides the checkbox. If an old plan requires in-app AI, choose 填入手动输入建议 in the dialog, then 按反馈重拟. If a failed build cannot be resent, choose 引用需求, edit the request and ask for a new plan.

<a id="verify"></a>

## Verify the result and make a change

1. In the new app, add B then A on the same date. If the approved plan calls for alphabetical order, check that A appears first. Review **Checks**. If **Goals** (目标) is available, expand 这版的依据 to compare the prompt and approved plan. **Manual checks** (人工验收) keep your marks in this tab only.
2. Try **Text and theme** (修改文本与主题) in preview or **Visual editing** (可视修改) in Code. To style an element, select it and use 微调样式 → 暂存到代码 → 保存版本. Only static text mapped to source supports direct editing. For dynamic content, describe the change in chat. Edited versions may lack the original goals.
3. In local Codex mode, some apps can draft text, cite a manual or extract cup details. Review each request and its source text before confirming. AI calls may consume your allowance. Automated checks skip them.

To remove existing in-app AI, send “Disable in-app AI” on its own. If the result still uses AI, the edit fails. The old version retains its AI capability and still requires confirmation for each request. The system may miss conditional or multiline instructions. Select **Use local logic only** when reviewing the plan.
