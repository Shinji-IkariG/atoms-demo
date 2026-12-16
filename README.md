<h1 align="center"><img src="web/public/mark.svg" width="36" alt=""> Atoms Demo</h1>

<p align="center"><strong>Turn your ideas into software.</strong></p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/ideas.en.md">Examples</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="docs/self-host.en.md">Deploy</a>
</p>

Atoms Demo is an open-source platform for building software with AI. Describe what you have in mind, work out the details with AI, and try the first version in your browser. Want to change something? Click it and say what you’d like instead. You can revisit any version and take the code with you.

![Atoms Demo asks what you want to build. The home screen includes a prompt box, planning and build controls, and three hands-on sample apps, and a gallery of visual styles. The workspace UI is in Chinese.](docs/images/home.png)

**Try a working app first.** In local mode, open a card on the home screen. Explore a brand workspace, send a repair back for rework, or check a batch of ceramic cups. Each demo starts with fictional data. No model request or project creation occurs while you try it.

- Choose **Requirements and plan** (需求与方案) to see the request, workflow and checks. Use it as a starting point for a new app.
- Choose **Save as project** (保存为项目) and confirm to keep an editable copy with the records you saved. Choose **All examples** (全部示例) for an empty copy.

## Start with one sentence

You don’t need a complete plan. Try the first version and let it give you ideas for the next one.

| Start with an idea | Refine it after you try it |
| --- | --- |
| Make a birthday card. When I open the envelope, a cake and a message slide out. | Hide the message until I tap the last candle to blow it out. |
| Four of us took turns paying for things on a trip. Work out who owes whom. | One friend missed dinner. Split that bill only among the people who ate. |
| Show me a color for three seconds, then let me pick it out of four swatches. | After three correct guesses in a row, make the colors harder to tell apart. |

[Explore the prompts and try a second version](docs/ideas.en.md)

## Build it together

1. **Shape the idea.** Choose **Preview plan** (先看方案) to review the features and how to test them. Answer questions, edit the plan, or ask AI to revise it. If you already know what you want, choose **Build directly** (直接构建). AI may still ask about choices that affect how the app works.
2. **Try it.** Choose **Approve and build** (批准并构建) when the plan looks right. Use the app in the live preview and check both desktop and phone layouts.
3. **Point to a change.** Use **Select element** (点选元素) to show AI what you mean. You can also edit text and styles yourself or work directly in HTML, CSS, and JavaScript.
4. **Keep both versions.** Open **Version history** (版本历史) to compare changes, restore code, or make a copy to try a different direction.

With a local Codex login, you can also build AI into the app itself. A reading journal could turn a selected passage into a quiz question. You review the instructions and text before each request.

## Quick start

Use a private Linux machine with Node.js 24.14+, pnpm 10.34.10 and the [Codex CLI](https://developers.openai.com/codex/cli/). The workspace UI is currently in Chinese.

| Choose one setup | What runs where |
| --- | --- |
| [From source](#from-source) | Build the app and run Node.js against your own PostgreSQL 17 instance. No Docker required. |
| [Docker Compose](#docker-compose) | Build the web image and run it alongside PostgreSQL 17 with Docker and Compose v2. The AI bridge stays on the host. |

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

**OpenAI API key** · Plan, build, and edit through the Codex SDK without signing in to ChatGPT. Built-in examples and in-app AI require the local login mode. Store [your key](https://platform.openai.com/api-keys) in a private file **outside the repository** and replace the path below. API usage is [billed separately](https://developers.openai.com/api/docs/quickstart).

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
| Download app (下载应用) | An offline HTML file without workspace data or the workspace AI service |
| Code → Download source (下载源码 ZIP) | HTML, CSS and JavaScript snippets. They use the preview runtime and contain no app data. |
| Data → Export (导出 JSON) | Saved app data for your records. One-click import is unavailable. |

Restoring a version changes the code and keeps the latest data. Export your data first in case the older code can’t read newer fields.

## Architecture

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

[Deployment guide](docs/self-host.en.md) · [Example prompts](docs/ideas.en.md) · [Hands-on tutorial](docs/creator-walkthrough.en.md)

More in Chinese · [Architecture](docs/architecture.md) · [In-app AI](docs/runtime-ai.md) · [Operations](docs/operations.md) · [Recovery](docs/recovery.md) · [Security](SECURITY.md)

Atoms Demo is an independent, unofficial implementation inspired by [Atoms.dev](https://atoms.dev/). Released under the [MIT License](LICENSE).
