# Save records, back up data and restore a version

[简体中文](data-and-versions.md)

**Submit the form inside the app before leaving.** Refreshing, switching versions or closing the page can erase text still in a form. Keep a separate copy of important drafts. These examples work in [manual mode](self-host.en.md#without-ai) and local Codex mode. Entry, saving and export require no model calls.

## Example 1 · Keep a pottery inspection

1. Under **体验应用** on the home page, open **陶杯验收簿** (pottery inspection). In the sample draft, change 306 to 305 for 溪月-18. Check each entry, tick **我已逐杯核对杯号和容量** (I checked each ID and capacity) and click **确认保存 3 只杯子** (save three cups). The count should rise from 4 to 7.
2. Closing the trial will still discard these temporary records. Choose **保存为项目** (save as project) → **创建并打开** (create and open). The copy includes the sample data and submitted records. In manual mode, use **已存记录** to jump to the search field. Search for 溪月 and check that 溪月-18 shows 305. Reopen this project from the project list next time. Choosing **空白副本（6）** → **陶杯验收簿** on the [home page](images/manual-home.png) creates a separate project without these seven records.
3. If the connection drops or no reply arrives, the project may already exist. Keep the page open. Once online, under **保存结果未确认** (save unconfirmed), select **查看保存结果** (check save result). Saving may still be in progress. Check again later. If still missing, use **重试创建** (retry creation) to reuse the original submission. Already closed the trial? Refresh the home page and check the project list first.

## Example 2 · Keep articles added in two tabs

1. On the home page, choose **空白副本（6）** → **发稿清单** (editorial calendar). Open the same project in two tabs. In tab A, enter “Spring” and a date, click **＋ 添加稿件** (add article) and wait for the save to finish. In tab B, still showing the earlier list, add “Summer” the same way.
2. If tab B shows **有未保存的应用数据** (unsaved app data), first use **下载暂存** (download pending data) or **下载最新数据** (download latest data) to keep a copy of “Summer”. Refreshing erases changes held only in memory. For a dropped connection or missing reply, reconnect, click **重试** (retry) and check the list before entering anything again.
3. If another tab has saved changes and you see a conflict, stop editing in A. Verify the download from B and copy any unfinished form text elsewhere. In B, choose **放弃并重载** (discard and reload). This discards B’s pending changes. Check for “Spring”, then use the file to re-enter “Summer” only if missing. After saving, reopen the project and verify each article appears once.

## Choose a download before restoring

- **下载应用** (download app) gives you offline HTML without project records, online sessions or AI access. The browser that opens the file stores new records separately. They never sync back to the project.
- **数据** (data) → **导出 JSON** (export JSON) backs up saved project records. It excludes unfinished forms and pending changes. Both **导出 JSON** and **导出当前数据** in the restore dialog fetch the latest saved records from the server. The displayed data can lag behind other tabs. Resolve pending saves in all tabs, reopen the project and check the records before exporting. If export fails, reconnect and export again.
- **版本历史** (version history) tracks code. All versions share project data. Actions while viewing an older version are temporary. Pause edits in other tabs, select an older version and choose **恢复此版** (restore this version) → **导出当前数据** (export current data). Check the backup for the records you need before selecting **确认恢复** (confirm restore). Data stays current, so older code may miss newer fields. Keep the JSON for comparison and manual entry. Restoring code does not import the file.

## Test whether both versions can read a record

In **版本历史**, select an older version and open **与当前版对比**. The buttons available depend on the saved interaction steps for each version.

| Control | Sample written by | Sample read by |
| --- | --- | --- |
| 检查旧版数据沿用 | Selected version | Current version |
| 检查恢复后能否读取 | Current version | Selected version |

The check uses a random test value in isolated previews. It leaves project records and saved checks untouched. A passing sample covers just that input and the observed screen. An inconclusive result can reflect a different field or view. Export your current data and verify important records before restoring.

If local storage fails in a downloaded app, keep the tab open and choose **下载 JSON 备份** when shown. This saves the most recent valid snapshot the host received. Unsaved input and changes rejected before sending may be missing. Check the file before closing the tab.
