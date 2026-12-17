<h1 align="center"><img src="web/public/mark.svg" width="36" alt=""> Atoms Demo</h1>

<p align="center"><strong>Turn your ideas into software.</strong> · English · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="#try-image">Try without AI</a> ·
  <a href="#quick-start">Set up AI</a> ·
  <a href="docs/creator-walkthrough.en.md">Tutorial</a> ·
  <a href="#architecture">Architecture</a>
</p>

Atoms Demo is an open-source web app builder with a Chinese interface. Describe a workflow, review the plan and approve the build. Try the app, point to what you want changed and open Checks to see which actions were tested in the new version.

*The app below was built from an approved plan using a personal Codex login. The Docker demo includes no model credentials.*

![The workspace shows the conversation alongside a preview of the app built from the approved plan.](docs/images/approved-workspace.png)

<a id="try-image"></a>

## Try a working app without AI

The [Docker Hub image](https://hub.docker.com/r/ikarishinji/atoms-demo) lets you try examples, edit code and save versions without Node.js or model credentials. To generate an app from a prompt, [connect your own AI provider](#quick-start).

On macOS or Linux, use Git, Bash and a local Docker installation with Compose v2 supporting `up --wait`. Run as a non-root user with Docker access.

```bash
git clone https://github.com/Shinji-IkariG/atoms-demo.git &&
cd atoms-demo &&
./scripts/try-image.sh
```

Open the address printed by the [launcher](scripts/try-image.sh), usually [127.0.0.1:15173](http://127.0.0.1:15173/). [Compose](compose.image.yaml) runs `ikarishinji/atoms-demo` and PostgreSQL 17. Only the web port is published, on loopback.

![Home with AI disabled. Save a prompt as a draft, try three apps with sample data or choose one of six blank copies.](docs/images/manual-home.png)

1. **Try an app.** Under 体验应用, send a repair back for rework (社区维修站), check a batch of ceramic cups (陶杯验收簿) or review two weeks of brand mentions (品牌 GEO 工作台). You can try all three before creating a project.
2. **Keep your work or start empty.** Save a record in the app, then choose **Save as project** (保存为项目) → **Create and open** (创建并打开). The copy includes sample data and saved changes. To start without records, choose **空白副本（6）** (Blank copies) on the home page and pick an app.
3. **Make a change.** In the repair project, choose **修改文本与主题** (**修改** on a phone). Change the heading, select **暂存文字**, pick **松石绿** and choose **保存版本**. Reload and look for v2, the new heading and the original repair data. [Follow the editing and restore walkthrough](docs/creator-walkthrough.en.md#manual-edit).

To reuse only the prompt, open **Requirements and plan** (需求与方案). Copying the prompt to the home page ends the trial and leaves its data behind. Edit the text and choose **Save draft** (存为草稿).

Run `./scripts/try-image.sh stop` to pause. To resume, run `./scripts/try-image.sh` in the same directory with your original settings. Keep `.local/pg-password` with its database volume. The volume is tied to the original directory. For a different port on first use, run `PORT=25173 ./scripts/try-image.sh`. [Image guide](docs/dockerhub.md) · [Port changes and restarts](docs/self-host.en.md#image-install) · [Manual mode from source](docs/self-host.en.md#without-ai) · [Backup and restore](docs/image-recovery.en.md) · [Upgrade and rollback](docs/image-upgrade.en.md)

## Start with one sentence

[Connect AI](#quick-start) to turn a prompt into an app. Try the first version, then describe one change.

| Start with an idea | Refine it after you try it |
| --- | --- |
| Make a birthday card. When I open the envelope, a cake and a message slide out. | Hide the message until I tap the last candle to blow it out. |
| Four of us took turns paying for things on a trip. Work out who owes whom. | One friend missed dinner. Split that bill only among the people who ate. |
| Show me a color for three seconds, then let me pick it out of four swatches. | After three correct guesses in a row, make the colors harder to tell apart. |

[Explore the prompts and try a second version](docs/ideas.en.md)

## Build it together

1. **Review the plan.** Choose **Preview plan** (先看方案) to review the features and how to test them. Answer questions, edit the plan or enter feedback and choose **Revise** (按反馈重拟). You can also choose **Build directly** (直接构建). AI may still ask about choices that affect the app.
2. **Try the first version.** When the plan looks right, choose **Approve and build** (批准并构建). Switch between desktop and phone previews and try the action that matters most.
3. **Request a change.** Choose **Select element** (点选元素) in the preview toolbar, select the part you want to change and describe the result. You can also edit text, styles, HTML, CSS or JavaScript yourself.
4. **Check the new version.** Open **Checks** (检查) to see which steps ran. Test any remaining business rules yourself. In **Version history** (版本历史), compare changes, restore earlier code or make a copy to try another approach.

**While the plan is being checked**, you may see the proposed goal and a list of modules. Expand the list to check the scope. Wait for the full plan before you approve it. If the home page reports a lost connection, choose **Check again** (重新检查). Your draft stays in place and the check only reads service status.

With a local Codex login, select **Use local logic only** (只用本地逻辑，不启用应用内 AI) when [reviewing the plan](docs/creator-walkthrough.en.md#build) to keep AI out of the finished app. Building still uses your Codex allowance. In apps with AI, you review and confirm the instructions and text before each request.

[An earlier Codex home screen](docs/images/home.png) shows the planning and build controls. See [Try without AI](#try-image) for the current example picker.

## Quick start

**Generate apps with your own AI access.** Use a separate checkout on a private Linux machine with Node.js 24.14+, pnpm 10.34.10 and the [Codex CLI](https://developers.openai.com/codex/cli/). Both paths below build from source. Each uses a private AI bridge on the host. Planning, building and revisions use your model allowance.

| Choose one setup | What runs where |
| --- | --- |
| [From source](#from-source) | Build the app and run Node.js against your own PostgreSQL 17 instance. No Docker required. |
| [Docker Compose](#docker-compose) | Use Docker and Compose v2 to build the web image and run Web and PostgreSQL 17 in separate containers. |

### Connect AI first

Open two terminals at the root of the downloaded repository. In **terminal 1**, install dependencies and start **one** of the following bridges. Keep it running.

```sh
pnpm install --frozen-lockfile
```

**Codex login** · Plan, build, edit, try built-in examples, and use AI inside your apps. Skip the first command if you’re already signed in.

```sh
codex login
codex login status
BRIDGE_AUTH=local pnpm agent
```

**OpenAI API key** · Plan, build, and edit through the Codex SDK without signing in to ChatGPT. This mode excludes built-in examples and in-app AI. If an earlier plan requires in-app AI, request a revised plan with manual input. Store [your key](https://platform.openai.com/api-keys) in a private file **outside the repository** and replace the path below. API usage is [billed separately](https://developers.openai.com/api/docs/quickstart).

```sh
export OPENAI_API_KEY_FILE=/run/secrets/openai_api_key
BRIDGE_AUTH=service pnpm agent
```

Both options use the Codex CLI. Prompts, plans and relevant code may go to the model provider. Keep secrets out of prompts. [Try the workspace without a model account](docs/self-host.en.md#without-ai).

### From source

In **terminal 2**, use a [dedicated PostgreSQL 17 database](docs/self-host.en.md#native-postgresql). By default, the app connects to `127.0.0.1:55432` as `atoms`, opens the `atoms` database and reads its password from `.local/pg-password`. Use `PGPORT` and `PG_PASSWORD_FILE` to override them.

Run one of these blocks, matching the bridge in terminal 1.

**Codex login**

```sh
pnpm build
GENERATION_MODE=local pnpm start
```

**OpenAI API key**

```sh
pnpm build
GENERATION_MODE=service pnpm start
```

Leave the server running and [open the workspace](#open-the-workspace).

### Docker Compose

In **terminal 2**, use a non-root account with Docker access. Pick a unique project name and unused ports.

```sh
export COMPOSE_PROJECT_NAME=atoms-home
export ATOMS_UID="$(id -u)"
export ATOMS_GID="$(id -g)"
export PORT=5173 PG_LOCAL_PORT=55432
```

| AI access | Build and start |
| --- | --- |
| Codex login | `pnpm local:up` |
| OpenAI API key | `pnpm service:up` |

Compose builds the web image and starts both containers. Keep the database volume and the generated `.local/pg-password` together.

### Open the workspace

Visit [127.0.0.1:5173](http://127.0.0.1:5173/). Describe your idea and choose **Preview plan** (先看方案). To save it without calling a model, choose **Save draft** (存为草稿).

In [health status](http://127.0.0.1:5173/api/health), look for `generation: true` and the matching provider, `local` or `service`. This checks connectivity. Your first model request tests access and quota. [Troubleshooting and restarts](docs/self-host.en.md#check-and-restart).

> Keep the workspace private. It has no public sign-in screen. Projects live on the server and are linked to a browser cookie. Clearing the cookie can make them inaccessible.

## Take your work with you

| Choose | What you get |
| --- | --- |
| Download app (下载应用) | Standalone HTML without project records, online sessions or AI access. The browser stores new records locally. [Edit in one tab](docs/data-and-versions.en.md#offline-save). |
| Code → Download source (下载源码 ZIP) | HTML, CSS and JavaScript snippets. They use the preview runtime and contain no app data. |
| Data → Export (导出 JSON) | Latest app data saved on the server. Pending edits are excluded. One-click import is unavailable. |

Restoring a version changes the code and keeps the latest data. Export your data first in case the older code can’t read newer fields.

## Architecture

The host bridge and model provider are used only when AI is configured. The manual demo runs the workspace, API and database without them.

```mermaid
flowchart LR
    P["Sandboxed preview"] <-->|MessageChannel| W["React workspace"]
    W <-->|HTTP / SSE| A["Node.js API"]
    A <--> D[("PostgreSQL 17")]
    A <-->|Unix socket| B["Host bridge"]
    B -->|Codex SDK| M["Model provider"]
```

- The API stores task progress in PostgreSQL and streams updates to the browser. Refreshing the page reconnects you to the task.
- Each successful build saves a version and updates the active version in one transaction. App data is stored separately, up to 100,000 JSON-encoded bytes per project.
- Generated apps run in a restricted iframe. The host bridge handles model credentials.

## Documentation

- [Example prompts](docs/ideas.en.md) · [Hands-on tutorial](docs/creator-walkthrough.en.md) · [Saved data and versions](docs/data-and-versions.en.md)
- [How generation and review work](docs/agent-loop.en.md) · [Deployment guide](docs/self-host.en.md) · [License notices](docs/licenses.md)
- In Chinese · [Architecture](docs/architecture.md) · [In-app AI](docs/runtime-ai.md) · [Operations](docs/operations.md) · [Recovery](docs/recovery.md) · [Security](SECURITY.md)
- For maintainers · [Publishing the Docker image (Chinese)](docs/publish-image.md)

Atoms Demo is an independent, unofficial implementation inspired by [Atoms.dev](https://atoms.dev/). Released under the [MIT License](LICENSE).
