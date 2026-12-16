# Try an existing app

[English README](../README.md) · [简体中文](creator-walkthrough.md)

[Start the workspace in local mode](self-host.en.md#without-ai) and choose **Try a generated app** (试用已生成应用). Each selection creates an editable copy. Creating a copy costs no model credits. Features that call AI require a local Codex login and your confirmation for each request. These examples are available in local mode only.

| App | What to try |
| --- | --- |
| Community event writer (社区活动文案台) | Draft an invitation from event details with AI, or write and edit it yourself. |
| Manual Q&A (说明书问答) | Paste an excerpt, ask a question and check the passage cited in the answer. |
| Pottery inspection (陶杯验收簿) | Extract a cup ID and capacity with AI, correct them and confirm the inspection result. |
| Editorial calendar (发稿清单) | Sort by date, search by title and save entries without using a model. |

## Edit a title and restore a version

The recording starts with a downloaded calendar and then switches to a workspace copy. The edit and restore are manual. No AI requests are made.

![A title search in the offline calendar. In the workspace, the title is edited, a third entry is added and the original title is restored. All three entries remain.](images/walkthrough.gif)

### Try the offline file

Download the [standalone calendar](../examples/editorial-calendar.html) from its GitHub file page and open it in a browser. Add two titles containing 封面 and a third named 春季特刊. Search for 封面 to see two results. Offline data stays in that browser. Moving the file, switching browsers or clearing browser data can make entries inaccessible.

### Change a workspace copy

Open **Editorial calendar** (发稿清单) in the workspace. It starts with its own data, separate from the offline file.

1. Add **B 版封面** and **A 版封面**, in that order, both dated April 8, 2027. The example keeps entries with the same date in insertion order, so B appears first.
2. Use **Select element** (点选元素) on the preview toolbar and click the title. Choose **Edit this text** (修改这段文字), replace it with **春季刊 · 发稿清单**, then choose **Stage text** (暂存文字到代码) and **Save version** (保存版本).
3. In version 2, add **春季特刊** for April 2, 2027. It should appear first. Search for 封面, clear the search, wait for the save and refresh. All three entries should remain.
4. Open **Version history** (版本历史) → **Version 1** (版本 1) → **Restore this version** (恢复此版) → **Confirm** (确认恢复). The original title returns. The third entry stays.

![Version 2 of the calendar with three entries. The change request in the lower left has not been sent.](images/workspace.png)

## Build your own version

[Connect AI](../README.md#connect-ai-first) and start a new project. This time, ask for alphabetical order when dates match. Plans, revisions and builds use your model allowance. Use sample data.

> Build an editorial calendar with a title and date for each entry. Sort by date, let me search by title, and keep entries when I reopen the app.

Choose **Preview plan** (先看方案). Review the plan, answer any questions and ask for titles on the same date to be sorted alphabetically in **Feedback** (方案反馈). Choose **Revise** (按反馈重拟), check the updated plan and choose **Approve and build** (批准并构建).

Enter B and then A again with the same date. This time, A should come first. Verify the order yourself. Try **Select element** (点选元素) to request a change to the list, or edit the theme and save a version.

A completed build means the workspace has saved code. Test the interactions you care about, including search, saving and reopening. Historical previews do not save edits. Restoring code keeps the latest data. Export data separately before restoring an older version.
