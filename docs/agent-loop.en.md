# How the workspace chooses an implementation and checks a version

[简体中文](agent-loop.md) · [Walkthrough](creator-walkthrough.en.md#build-your-own-version) · [Service boundaries](architecture.md) · [API contracts](contracts.md)

Consider a request to manage articles and video scripts by brand and schedule approved drafts on a local calendar. The user then limits the suggested channels to a newsletter and a website. Check that the plan retains both formats, review, scheduling and the revised channel list. Home page trials load bundled examples and skip this generation flow.

```mermaid
flowchart TD
    I["Request"] -->|Preview plan| P["plan · Draft a proposal"]
    P --> U["User reviews scope, questions and feedback"]
    U -->|Revise| P
    U -->|Approve and build| B["build · Use the current scope"]
    I -->|Build directly| B
    B -->|Direct build needs clarification| U
    B --> R{"Can existing components cover the work?"}
    R -->|Configuration fits| S["Compose locally"]
    R -->|Other requests| C["Custom code or incremental patch"]
    C -->|When needed| M["Model review and bounded repair"]
    C -->|Skip review| V["Web validates code and capabilities"]
    M --> V
    S --> V
    B -->|Execution conflict after approval| F["Job fails, active version stays in place"]
    F -->|User revises scope and requests a plan| P
    V -->|Valid| D["Commit version in a transaction"]
    D --> T["Isolated browser checks and manual testing"]
    T -->|User submits an edit| B
```

## What the user approves

1. With generation enabled, the default home action starts a `plan` job. The `blueprint` covers the goal, responsibilities, actions, data and acceptance checks. It can ask up to two blocking questions. Missing steps in a complex workflow or suspected omissions can trigger a second design pass. If it drops or changes pending questions or choices, the draft wins. [Planning](../bridge/product-design.ts)
2. **Revise** (按反馈重拟) creates a new plan job from the retained text, answers and feedback. The latest explicit changes override earlier assumptions. Answer all remaining questions before approval. **Approve and build** can include feedback directly. The final text and answers become `plan` on a new `build` job. A direct build may pause for clarification. Neither a completed plan nor a clarification creates a code version. [Approval UI](../web/src/ProposalReview.tsx) · [Feedback](../web/src/revision.ts) · [Model input](../bridge/prompt.ts)
3. The current UI sends `proposalId` when revising or approving. Under the project lock, the server verifies the latest proposal and base version. Stale submissions get HTTP 409. Replaying the same job ID and request retrieves the existing job. Follow-up changes use the project prompt, current request, selection, active source and available prior design and scenario. Saved records are not attached automatically. Text in prompts or code may reach the provider. [Job storage](../server/database.ts)

**Execution limits.** Suppose the user insists on submitting an application to a remote system and the plan explicitly says this is unavailable. The [scope check](../bridge/execution-limits.ts) can add a question to a plan with no pending questions or pause a direct build. The user can agree to prepare the application locally and submit it by hand, or remove the unsupported action. If an approved build still returns a clarification, [Web fails the job](../server/provider.ts) and retains the approved text and any active version. Adjust the scope and request a new plan. This check depends on wording and known limits. It can miss other phrasings.

## Choosing an implementation

The [runner](../server/runner.ts) contacts a private host [bridge](../bridge/main.ts) over a Unix socket. [Protocol 7](../server/provider.ts) carries phases and results as newline-delimited JSON on that connection. One `/generate` request can make several [Codex SDK calls](../bridge/sdk.ts). Each starts a fresh thread with a temporary working directory, a read-only sandbox and an output schema. Tool execution and web search are disabled. The model returns structured text. The workspace validates it, stores code and runs the preview.

| Path | How it works |
| --- | --- |
| [Composition](../bridge/studio/selection.ts) | A new project needs an approved multi-format editorial workflow and no selected element. The model proposes a configuration. [Coverage checks](../bridge/studio/coverage.ts) compare formats, channels, scheduling and other requirements, allowing at most one correction. The channel check applies to suggestions. Forms still accept custom channels. The [local compiler](../bridge/studio/compile.ts) assembles HTML, CSS and JavaScript. Storyboards and manual scheduling do not render video files or publish externally. |
| [Custom code](../bridge/product.ts) | Single tools, general business apps, targeted element edits and requests outside component capabilities take this path. Recomposition requires a match to a current or recognized historical implementation. For other edits, more than 28,000 UTF-16 units across the three files triggers a bounded find-and-replace patch. Smaller edits request complete files. |

`focused` and `platform` inform [review depth](../bridge/product-depth.ts). Component selection is separate. A short new request can warrant an independent review for duplicate deductions, recalculation after corrections or duplicate imports. In the [fixed cases](../tests/agent-quality-budget.test.ts), importing transactions in bulk and deduplicating by ID takes `compose → review`, while deduplicating lines of text takes `compose`. The consistency rule targets initial builds. Existing apps can still qualify for review through other paths, such as a large patch.

## What still needs verification

- **Model review.** Some complex custom builds and large patches get a fresh thread to compare the approved scope, code and [static evidence](../bridge/quality-review.ts). For a valid draft with mandatory fixes, the system attempts one repair only if it can also review the patch. [Structural checks](../bridge/verified-repair.ts) protect known interactions. Outstanding blockers must disappear or strictly decrease without substitutions or disguised downgrades. An incomplete review can leave the original draft with a warning. If the initial source was invalid, a necessary correction that passes validation may ship with an explicit review timeout warning. Invalid code cannot become a version.
- **A reproducible limit.** Each generation job has at most five SDK calls. In [this fixture](../tests/review-call-budget.test.ts), two configuration attempts omit the calendar. Custom implementation and review consume two more calls. One remaining call cannot cover both repair and recheck, so the valid draft keeps a warning about the gap. A `review` phase may also reflect local validation. The [browser SSE stream](../server/api.ts) carries stored job snapshots. Phase counts do not measure SDK calls. [Time and cancellation](quality/budgets.md)
- **Runtime evidence.** Web [validates](../server/validate.ts) file structure, resources, JavaScript syntax and declared AI calls. A transaction commits the generated version, active pointer and final job status. [Browser checks](../web/src/useChecks.ts) run on empty desktop and phone copies using available scenarios. Eligible reopen checks pass synthetic test data to a fresh copy and look for reads, visible output and retention under the original key. Manually create identically titled drafts for two brands, switch channels, reschedule, reopen and verify both records. [Acceptance checks](intent-acceptance.md)

## In-app AI and stored data

Build approval is separate from permission to send app content. When the [approved plan and answers](../server/approved-mode.ts) still clearly specify the AI setting, the server rejects a conflicting build. Free-form rewrites can make that check inconclusive. Only an eligible active version in `local` mode can request text. The user reviews and confirms each instruction and input. Web checks ownership, version, revision and concurrency before calling [`/content`](../server/content.ts). This creates no build job or code version. Automated checks, historical previews and offline HTML skip real AI calls. [Runtime contract](runtime-ai.md)

When `appStore.set` accepts a local write in the [sandbox](../shared/sandbox.html), the [workspace](../web/src/useAppData.ts) submits it against a data revision. Wait for server confirmation. On load, the active version cannot overwrite existing keys before the first user interaction. Versions share project data. Restoring switches code only. If the app saves source text or generated content, that material becomes part of its data. [Conflicts, exports and recovery](data-and-versions.en.md)

## Reproduce without a model

In a dedicated checkout with Node.js 24.14+ and pnpm 10.34.10, run fixed-input tests for plan review, channel constraints, short consistency requests, repair budgets and event bindings.

```sh
pnpm install --frozen-lockfile
node --test \
  tests/plan-reflection.test.ts \
  tests/channel-requirement.test.ts \
  tests/agent-quality-budget.test.ts \
  tests/review-call-budget.test.ts \
  tests/repair-existing-flow.test.ts
```

The [execution conflict test](../tests/unsupported-approval.test.ts) and browser cases require a [dedicated PostgreSQL 17 database](self-host.en.md#native-postgresql) with permission to create temporary test schemas. First check pre-approval choices and version preservation on failure after approval. For browser tests, use Chrome and free port 5179. The [test server](../tests/support/serve.ts) defaults to fixed responses. [Playwright](../playwright.config.ts) exercises desktop and mobile approval with feedback, stale plan rejection, per-request consent and canceling a restore. These tests do not measure live model quality.

```sh
node --test tests/unsupported-approval.test.ts
pnpm build
pnpm exec playwright test \
  tests/browser/proposal-first.spec.ts \
  tests/browser/approval-latest.spec.ts \
  tests/browser/content-consent.spec.ts \
  tests/browser/version-recovery-context.spec.ts
```
