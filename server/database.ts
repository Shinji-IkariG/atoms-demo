import type { Started } from './provider.ts'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import pg from 'pg'
import { verifiedExamples } from './verified-examples.ts'
import type { TrialSnapshot } from '../shared/trials.ts'
import { copySignature } from './trials.ts'
import { validateFiles } from './validate.ts'
import { blueprint, isProposal, planText, planPreview, type PlanPreview } from '../shared/intent.ts'
import { approvedMode, checkRuntimeAI } from './approved-mode.ts'
import { reopenPlan } from '../shared/reopen.ts'
import type { Report, ReportInput, Observation, Scenario } from '../shared/checks.ts'
import type { PoolClient } from 'pg'
import { startJob, agentBuild, createProject, agentPlan, buildResponse, initialTitle } from '../shared/contracts.ts'
import type {
  AgentBrief, AgentResult, AppState, CreateProject, EditFiles, ForkProject, Job, Project, SaveState, Stage,
  Provider, StartJob, UpdateProject, Version, VersionInfo, Workspace,
} from '../shared/contracts.ts'
import type { ContentRequest, ContentStatus } from '../shared/content.ts'
import { CONTENT_LIMIT, CONTENT_TIMEOUT, CONTENT_WINDOW } from '../shared/limits.ts'
import { ApiError, conflict, missing } from './problem.ts'

const projects = 'id, title, prompt, favorite, revision, created_at::float8 AS "createdAt", updated_at::float8 AS "updatedAt", active_id AS "activeId"'
// Keep the stored blueprint readable by the strict protocol 5 parser.
const blueprintField = `CASE WHEN architecture IS NULL THEN blueprint
  ELSE blueprint || jsonb_build_object('architecture',architecture) END AS blueprint`
const promptDigest = (prompt: string) => createHash('sha256').update(prompt).digest('hex')
const jobs = `id, kind, instruction, plan, selection, base_id AS "baseId", status, notes, ${blueprintField}, events, created_at::float8 AS "createdAt"`
const versions = 'id, number, notes, created_at::float8 AS "createdAt", verification, content_ai AS "contentAI"'
function exposeVersion<T extends VersionInfo>(version: T) {
  if (!version.contentAI) delete version.contentAI
  return version
}
const scenarios = `scenario, (SELECT base.scenario FROM jobs j JOIN versions base ON base.id=j.base_id
  WHERE j.id=versions.id AND base.project_id=versions.project_id
    AND base.scenario IS DISTINCT FROM versions.scenario) AS "previousScenario"`
const versionFields = versions + ', files, suggestions, ' + scenarios
type Phase = Parameters<Started>[0]
const event = (stage: Stage, phase?: Phase, planPreview?: PlanPreview) => JSON.stringify([{ stage, at: Date.now(), phase, planPreview }])
// Drafts are transient. Keep phase history and SSE event ordering on every terminal path.
const terminalHistory = `CASE WHEN kind='plan' AND jsonb_array_length(events) > 0 THEN
  (SELECT jsonb_agg(item - 'planPreview' ORDER BY ord)
   FROM jsonb_array_elements(events) WITH ORDINALITY AS history(item, ord))
  ELSE events END`
const schemaFile = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')

export function connect(schema = 'public') {
  if (schema !== 'public' && !/^test_[a-f0-9]{32}$/.test(schema)) throw Error('Invalid database schema')
  const pool = new pg.Pool({
    user: process.env.PGUSER || 'atoms', database: process.env.PGDATABASE || 'atoms',
    host: process.env.PGHOST || '127.0.0.1', port: Number(process.env.PGPORT || process.env.PG_LOCAL_PORT || 55432),
    password: process.env.PGPASSWORD || readFileSync(process.env.PG_PASSWORD_FILE || '.local/pg-password', 'utf8').trim(),
    options: '-c search_path=' + schema, max: 10, connectionTimeoutMillis: 5000, statement_timeout: 10000,
  })
  pool.on('error', () => console.error('PostgreSQL 连接已断开。'))
  return pool
}

export async function openStore(schema = 'public') {
  const pool = connect(schema)
  async function txn<T>(fn: (db: PoolClient) => Promise<T>, read = false): Promise<T> {
    const db = await pool.connect()
    // pg removes the pool's idle error listener while the client is checked out.
    let connectionError: Error | undefined
    const onError = (error: Error) => { connectionError ??= error }
    db.on('error', onError)
    try {
      await db.query(read ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN')
      const value = await fn(db)
      if (connectionError) throw connectionError
      await db.query('COMMIT')
      return value
    } catch (error) {
      if (!connectionError) {
        try { await db.query('ROLLBACK') }
        catch (rollbackError) {
          connectionError = rollbackError instanceof Error ? rollbackError : new Error('Rollback failed')
        }
      }
      throw connectionError ?? error
    } finally {
      db.off('error', onError)
      db.release(connectionError)
    }
  }
  try {
    await txn(async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['atoms-schema-' + schema])
      if (schema !== 'public') await db.query('CREATE SCHEMA IF NOT EXISTS ' + schema)
      await db.query(schemaFile)
    })
  } catch (error) { await pool.end(); throw error }

  async function project(db: PoolClient, owner: string, id: string, lock = true) {
    const result = await db.query<Project>('SELECT ' + projects + ' FROM projects WHERE owner=$1 AND id=$2' + (lock ? ' FOR UPDATE' : ''), [owner, id])
    if (!result.rows[0]) throw missing()
    return result.rows[0]
  }
  async function ensureIdle(db: PoolClient, id: string) {
    const check = await db.query("SELECT 1 FROM jobs WHERE project_id=$1 AND status='running'", [id])
    if (check.rowCount) throw conflict('该项目有任务正在执行，请等待完成或先停止任务。')
  }
  async function saveVersion(db: PoolClient, p: Project, jobId: string, result: Extract<AgentResult, { files: unknown }>,
    contentAI = !!result.blueprint?.architecture?.ai) {
    const now = Date.now()
    const title = !p.activeId && p.title === initialTitle(p.prompt) ? result.title : p.title
    await db.query(`INSERT INTO versions(project_id,id,number,files,notes,created_at,scenario,suggestions,content_ai)
      SELECT $1,$2,COALESCE(MAX(number),0)+1,$3,$4,$5,$6,$7::jsonb,$8 FROM versions WHERE project_id=$1`,
    [p.id, jobId, result.files, result.notes, now, result.scenario ?? null,
      result.suggestions == null ? null : JSON.stringify(result.suggestions), contentAI])
    await db.query(`UPDATE projects SET active_id=$2, title=$3, updated_at=GREATEST(updated_at+1,$4),
      revision=revision+1 WHERE id=$1`, [p.id, jobId, title, now])
  }
  async function reserveCopy(db: PoolClient, owner: string, id: string, title: string, prompt: string, signature: object) {
    const copy = (await db.query<Project>(`INSERT INTO projects(owner,id,title,prompt,created_at,updated_at,fork_request)
      VALUES ($1,$2,$3,$4,$5,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING ` + projects,
    [owner, id, title, prompt, Date.now(), signature])).rows[0]
    if (!copy) {
      const existing = (await db.query<Project>(`SELECT ${projects} FROM projects
        WHERE owner=$1 AND id=$2 AND fork_request=$3::jsonb`, [owner, id, signature])).rows[0]
      if (!existing) throw conflict()
      return { project: existing, created: false }
    }
    return { project: copy, created: true }
  }
  async function workspace(owner: string, id: string): Promise<Workspace> {
    return txn(async db => {
      const p = await project(db, owner, id, false)
      const history = await db.query<Job>(`SELECT ${jobs},
        (kind='build' AND status IN ('failed','stopped') AND
          approval->>'digest'=$2 AND coalesce(approval->'expectedAI',approval->'originalAI')='true'::jsonb) IS TRUE AS "requiresRuntimeAI"
        FROM jobs WHERE project_id=$1 ORDER BY seq`, [id, promptDigest(p.prompt)])
      for (const job of history.rows) if (!job.requiresRuntimeAI) delete job.requiresRuntimeAI
      const list = await db.query<VersionInfo>('SELECT ' + versions + ' FROM versions WHERE project_id=$1 ORDER BY number DESC', [id])
      const active = p.activeId && (await db.query<Version>('SELECT ' + versionFields + ' FROM versions WHERE project_id=$1 AND id=$2', [id, p.activeId])).rows[0]
      const data = await db.query<AppState>('SELECT revision, "values" FROM app_data WHERE project_id=$1', [id])
      return { project: p, jobs: history.rows, versions: list.rows.map(exposeVersion), active: active ? exposeVersion(active) : null, data: data.rows[0] ?? { revision: 0, values: {} } }
    }, true)
  }
  // Only the exact latest source may supply approval. Keep it out of public job projections.
  type Approval = {
    digest: string, expectedAI?: boolean, originalAI?: true,
    manualProposalId?: string, manualRetryOf?: string
  }
  type Submission = { job: Job, brief?: AgentBrief, expectedAI?: boolean, manualBase?: boolean }
  async function submit(owner: string, id: string, input: StartJob, mode?: Provider): Promise<Submission> {
    return txn<Submission>(async db => {
      const p = await project(db, owner, id)
      if (input.manualOnly !== undefined && !startJob.safeParse(input).success) throw conflict('请重新确认本地方案。')
      const prior = (await db.query<Job & { approval: Approval | null }>(
        `SELECT ${jobs}, approval FROM jobs WHERE project_id=$1 AND id=$2`, [id, input.id])).rows[0]
      const matches = (job: Job) => job.kind === input.kind && job.baseId === input.baseId &&
        job.instruction === input.instruction && job.plan === (input.plan ?? null) && job.selection === (input.selection ?? null)
      if (prior) {
        const { approval, ...job } = prior
        if (!matches(job) || approval?.manualProposalId !== (input.manualOnly ? input.proposalId : undefined) ||
            (approval?.manualRetryOf && approval.manualRetryOf !== input.retryOf)) throw conflict('这次请求已经处理，请刷新后重试。')
        return { job }
      }
      const latest = input.proposalId !== undefined || input.retryOf !== undefined
        ? (await db.query<Job & { approval: Approval | null }>(`SELECT ${jobs}, approval FROM jobs WHERE project_id=$1 ORDER BY seq DESC LIMIT 1`, [id])).rows[0]
        : undefined
      if (input.retryOf !== undefined && (latest?.id !== input.retryOf ||
          (latest.status !== 'failed' && latest.status !== 'stopped') || !matches(latest))) {
        throw conflict('任务已变化，请重新打开项目核对最新任务。')
      }
      if (input.proposalId !== undefined) {
        if (latest?.id !== input.proposalId || !isProposal(latest) ||
            latest.baseId !== p.activeId || input.baseId !== p.activeId) {
          throw conflict('方案已失效，请重新打开项目核对最新方案。')
        }
        if (input.kind === 'build' && !input.plan) throw conflict('请确认最终方案后再构建。')
        if (input.kind === 'plan' && input.plan !== undefined) throw conflict('重新拟定方案时不能提交最终方案。')
      }
      if (input.baseId !== p.activeId || (input.revision !== undefined && input.revision !== p.revision)) throw conflict('当前版本已变更，请刷新后再次发送。')
      await ensureIdle(db, id)
      let expectedAI: boolean | undefined
      let originalAI = false
      const digest = promptDigest(p.prompt)
      const origin = latest?.approval
      // A veto can only restrict capability. Keep it across exact retries even if the prompt changes.
      const manualRetry = input.retryOf && (origin?.manualProposalId || origin?.manualRetryOf)
      if (input.manualOnly) {
        if (!latest || origin?.digest !== digest || latest.instruction !== input.instruction ||
            latest.selection !== (input.selection ?? null)) throw conflict('方案已失效，请重新拟定方案。')
        expectedAI = false
      } else if (manualRetry) {
        expectedAI = false
      } else if (input.kind === 'build' && latest && origin?.digest === digest) {
        if (input.retryOf !== undefined) {
          if (typeof origin.expectedAI === 'boolean') expectedAI = origin.expectedAI
          else originalAI = origin.originalAI === true
        } else if (input.proposalId !== undefined && latest.instruction === input.instruction &&
            latest.selection === (input.selection ?? null)) {
          const approved = blueprint.safeParse(latest.blueprint).data
          if (approved && input.plan) {
            expectedAI = approvedMode(approved, input.plan)
            // Unrecognized feedback leaves local generation open. Service still
            // needs a revised plan or an explicit veto before dispatch.
            if (expectedAI === undefined && approved.architecture?.ai) {
              const body = planText(approved)
              originalAI = input.plan === body || input.plan.startsWith(body + '\n')
            }
          }
        }
      }
      checkRuntimeAI(mode, expectedAI ?? originalAI)
      const approval: Approval | null = input.kind === 'plan' ? { digest }
        : input.manualOnly ? { digest, expectedAI, manualProposalId: input.proposalId }
        : manualRetry ? { digest, expectedAI, manualRetryOf: input.retryOf }
        : originalAI ? { digest, originalAI }
        : expectedAI === undefined ? null : { digest, expectedAI }
      const inserted = await db.query<Job>(`INSERT INTO jobs(id,project_id,kind,base_id,instruction,selection,plan,status,events,created_at,approval)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'running',$8,$9,$10) ON CONFLICT (id) DO NOTHING RETURNING ` + jobs,
      [input.id, id, input.kind, input.baseId, input.instruction, input.selection ?? null, input.plan ?? null, event('accepted'), Date.now(), approval])
      const job = inserted.rows[0]
      if (!job) throw conflict()
      const base = p.activeId ? (await db.query<Pick<Version,'files' | 'scenario' | 'contentAI'> & Pick<Job,'blueprint'>>(
        `SELECT v.files, v.scenario, v.content_ai AS "contentAI", ${blueprintField} FROM versions v JOIN jobs j USING (project_id,id)
          WHERE v.project_id=$1 AND v.id=$2`, [id, p.activeId])).rows[0] : null
      await db.query('UPDATE projects SET updated_at=GREATEST(updated_at+1,$2) WHERE id=$1', [id, Date.now()])
      const brief = {
        original: p.prompt, current:base?.files ?? null, previousScenario:base?.scenario ?? null,
        previousBlueprint: base?.blueprint?.questions.length === 0 ? base.blueprint : null,
        kind: input.kind, instruction: input.instruction,
        selection: input.selection, plan: input.plan,
      }
      return { job, brief, expectedAI, manualBase: base?.contentAI === false }
    })
  }
  // Serialize all terminal transitions with the project lock. Late results cannot publish another version.
  async function finish(owner: string, id: string, jobId: string, outcome:
    { status: 'complete', result: AgentResult } | { status: 'stopped' | 'failed', message: string }) {
    return txn(async db => {
      const p = await project(db, owner, id)
      const target = (await db.query<Job>('SELECT ' + jobs + ' FROM jobs WHERE id=$1 AND project_id=$2', [jobId, id])).rows[0]
      if (!target) throw missing()
      if (target.status !== 'running') return target
      let blueprint: Job['blueprint'] = null
      let notes: string
      if (outcome.status === 'complete') {
        if (target.baseId !== p.activeId) throw conflict()
        let value: AgentResult
        if (target.kind === 'build') {
          value = buildResponse.parse(outcome.result)
          if ('files' in value) await saveVersion(db, p, jobId, value)
          else {
            if (target.plan) throw Error('Plan already confirmed')
            // A direct request can return a proposal instead of an app. Bind that
            // proposal to the current project just like an explicit planning job.
            const digest = promptDigest(p.prompt)
            await db.query('UPDATE jobs SET approval=$2 WHERE id=$1', [jobId, { digest }])
          }
        } else if (target.kind === 'plan') {
          value = agentPlan.parse(outcome.result)
        } else throw Error('Invalid result kind')
        blueprint = value.blueprint ?? null
        notes = value.notes
      } else notes = outcome.message
      const result = await db.query<Job>(`UPDATE jobs SET status=$2, events=${terminalHistory} || $3::jsonb, notes=$4, blueprint=$5, architecture=$6,
        approval=CASE WHEN $2='complete' AND approval ? 'originalAI' THEN NULL ELSE approval END
        WHERE id=$1 AND status='running' RETURNING ` + jobs, [jobId, outcome.status, event(outcome.status), notes,
          blueprint && { ...blueprint, architecture: undefined }, blueprint?.architecture ?? null])
      if (!result.rowCount) throw conflict()
      return result.rows[0]!
    })
  }
  // A short-lived intervening job must invalidate the request even between polls.
  const matchesContent = `r.owner=$1 AND r.project_id=$2 AND r.version_id=$3 AND r.id=$4 AND r.status='running'`
  const contentValid = `EXISTS (
    SELECT 1 FROM projects p JOIN versions v ON v.project_id=p.id AND v.id=p.active_id
    WHERE p.owner=r.owner AND p.id=r.project_id AND p.active_id=r.version_id
      AND p.revision=r.revision AND v.content_ai
      AND NOT EXISTS (SELECT FROM jobs WHERE project_id=p.id AND (status='running' OR seq>r.job_seq))
  )`
  const nowMs = 'floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint'
  const expired = `r.created_at <= ${nowMs} - ${CONTENT_TIMEOUT}`

  return {
    workspace, submit, finish,
    async startContent(owner: string, id: string, versionId: string, input: ContentRequest): Promise<void> {
      await txn(async db => {
        const p = await project(db, owner, id)
        if (p.activeId !== versionId || p.revision !== input.revision) throw conflict()
        await ensureIdle(db, id)
        const version = await db.query('SELECT content_ai FROM versions WHERE project_id=$1 AND id=$2', [id, versionId])
        if (!version.rows[0]?.content_ai) throw new ApiError(403, 'AI_DISABLED', '当前版本未启用文本生成。')

        // Serialize admission across Web processes, never hold a lock during generation.
        await db.query('LOCK TABLE content_requests IN SHARE ROW EXCLUSIVE MODE')
        await db.query(`DELETE FROM content_requests WHERE created_at < ${nowMs} - 86400000`)
        if ((await db.query('SELECT 1 FROM content_requests WHERE id=$1', [input.id])).rowCount) {
          throw conflict('这次请求已经受理，请勿重复发送。')
        }
        await db.query(`UPDATE content_requests r SET status='timeout' WHERE status='running' AND ${expired}`)
        const usage = await db.query(`SELECT 1 WHERE EXISTS (SELECT FROM content_requests WHERE status='running')
          OR (SELECT count(*) FROM content_requests WHERE owner=$1 AND created_at > ${nowMs} - ${CONTENT_WINDOW}) >= $2`, [owner, CONTENT_LIMIT])
        if (usage.rowCount) throw new ApiError(429, 'RATE_LIMIT', '文本生成忙碌或请求过于频繁，请稍后再试。')
        await db.query(`INSERT INTO content_requests(owner,project_id,version_id,id,revision,job_seq,created_at,status)
          SELECT $1,$2,$3,$4,$5,max(seq),${nowMs},'running' FROM jobs WHERE project_id=$2`,
        [owner, id, versionId, input.id, input.revision])
      })
    },
    async contentCurrent(owner: string, id: string, versionId: string, requestId: string): Promise<boolean> {
      const result = await pool.query(`SELECT 1 FROM content_requests r
        WHERE ${matchesContent} AND NOT (${expired}) AND ${contentValid}`, [owner, id, versionId, requestId])
      return result.rowCount === 1
    },
    async finishContent(owner: string, id: string, versionId: string, requestId: string, status: ContentStatus): Promise<boolean> {
      return txn(async db => {
        const locked = await db.query('SELECT 1 FROM projects WHERE owner=$1 AND id=$2 FOR UPDATE', [owner, id])
        if (!locked.rowCount) return false
        const result = await db.query(`UPDATE content_requests r SET status=CASE
          WHEN ${expired} THEN 'timeout' WHEN ${contentValid} THEN $5 ELSE 'cancelled' END
          WHERE ${matchesContent} RETURNING NOT (${expired}) AND ${contentValid} AS valid`,
        [owner, id, versionId, requestId, status])
        return result.rows[0]?.valid === true
      })
    },
    async list(owner: string) {
      return (await pool.query<Project>(`SELECT ${projects},
        (SELECT number FROM versions WHERE project_id=p.id AND id=p.active_id) AS "activeNumber",
        j.kind AS "latestKind", j.status AS "latestStatus", j.base_id AS "latestBaseId",
        (j.status='complete' AND j.base_id IS NOT DISTINCT FROM p.active_id
          AND j.blueprint->'questions'->0 IS NOT NULL) AS "latestNeedsInput"
        FROM projects p LEFT JOIN LATERAL (
          SELECT kind, status, base_id, blueprint FROM jobs WHERE project_id=p.id ORDER BY seq DESC LIMIT 1
        ) j ON true
        WHERE p.owner=$1 ORDER BY p.updated_at DESC, p.seq DESC`, [owner])).rows.map(({ activeNumber, latestKind, latestStatus, latestBaseId, latestNeedsInput, ...project }) => ({
        ...project,
        ...(latestNeedsInput && { latestNeedsInput }),
        ...(activeNumber && { activeNumber }),
        ...(latestStatus && { latestKind, latestStatus, latestBaseId }),
      }))
    },
    async find(owner: string, id: string, forCreate = false) {
      return (await pool.query<Project>('SELECT ' + projects + ' FROM projects WHERE owner=$1 AND id=$2' +
        (forCreate ? ' AND fork_request IS NULL' : ''), [owner, id])).rows[0]
    },
    async create(owner: string, input: CreateProject) {
      return (await pool.query<Project>(`INSERT INTO projects(owner, id, title, prompt, created_at, updated_at)
        VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT(id) DO NOTHING RETURNING ` + projects,
      [owner, input.id, input.title ?? initialTitle(input.prompt), input.prompt, Date.now()])).rows[0]
    },
    async fromExample(owner: string, id: string, key: keyof typeof verifiedExamples, trial?: TrialSnapshot) {
      const signature = copySignature(key, trial)
      const sample = verifiedExamples[key]
      const { prompt } = createProject.parse({ id, prompt: sample.prompt })
      const result = agentBuild.parse(sample.result)
      validateFiles(result.files, result.blueprint?.architecture)
      const blueprint = result.blueprint
      if (!blueprint?.architecture || !result.scenario || !result.suggestions?.length) throw new Error('Invalid example')
      return txn(async db => {
        const destination = await reserveCopy(db, owner, id, result.title, prompt, signature)
        if (!destination.created) return destination
        const jobId = randomUUID()
        if (trial) await db.query('INSERT INTO app_data(project_id,"values",revision) VALUES ($1,$2,1)', [id, trial.values])
        const notes = trial ? '从已生成示例创建副本，包含体验时保存的记录' : '从已生成示例创建副本'
        await db.query(`INSERT INTO jobs(id,project_id,kind,instruction,status,events,notes,created_at,blueprint,architecture)
          VALUES ($1,$2,'edit',$3,'complete',$4,$3,$5,$6,$7)`,
        [jobId, id, notes, event('complete'), Date.now(), { ...blueprint, architecture: undefined }, blueprint.architecture])
        await saveVersion(db, destination.project, jobId, { ...result, notes })
        return { project: await project(db, owner, id, false), created: true }
      })
    },
    async fork(owner: string, id: string, versionId: string, input: ForkProject) {
      return txn(async db => {
        const source = await project(db, owner, id)
        const version = (await db.query<Pick<Version, 'id' | 'number' | 'files' | 'scenario' | 'contentAI'>>(
          'SELECT id, number, files, scenario, content_ai AS "contentAI" FROM versions WHERE project_id=$1 AND id=$2', [id, versionId])).rows[0]
        if (!version) throw missing()

        const { title, revision, dataRevision } = input
        const signature = { sourceId: source.id, versionId: version.id, title, revision, dataRevision }
        // Reserve the destination before checking revisions so retries survive later source edits.
        const destination = await reserveCopy(db, owner, input.id, title, source.prompt, signature)
        if (!destination.created) return destination
        const copy = destination.project
        if (source.revision !== revision) throw conflict()
        if (dataRevision !== null) {
          const data = (await db.query<AppState>('SELECT revision, "values" FROM app_data WHERE project_id=$1', [id])).rows[0]
          if ((data?.revision ?? 0) !== dataRevision) throw conflict('应用数据已更新，请刷新后重新创建副本。')
          if (data) await db.query('INSERT INTO app_data(project_id,"values") VALUES ($1,$2)', [copy.id, data.values])
        }
        const jobId = randomUUID()
        const notes = `从版本 ${version.number} 创建独立副本`
        await db.query(`INSERT INTO jobs(id,project_id,kind,instruction,status,events,notes,created_at)
          VALUES ($1,$2,'edit',$3,'complete',$4,$3,$5)`, [jobId, copy.id, notes, event('complete'), Date.now()])
        await saveVersion(db, copy, jobId, { title, notes, files: version.files, scenario: version.scenario }, version.contentAI)
        return { project: await project(db, owner, copy.id, false), created: true }
      })
    },
    async update(owner: string, id: string, input: UpdateProject) {
      return txn(async db => {
        const p = await project(db, owner, id)
        if (input.prompt !== undefined && p.prompt !== input.prompt) await ensureIdle(db, id)
        return (await db.query<Project>(`UPDATE projects SET title=COALESCE($1,title), prompt=COALESCE($2,prompt),
          favorite=COALESCE($3,favorite), revision=revision+1, updated_at=GREATEST(updated_at+1,$4)
          WHERE owner=$5 AND id=$6 AND revision=$7 RETURNING ` + projects,
        [input.title, input.prompt, input.favorite, Date.now(), owner, id, input.revision])).rows[0]
      })
    },
    async progress(jobId: string, stage: 'generating' | 'checking', phase?: Phase, preview?: PlanPreview) {
      const current = stage === 'generating' ? phase : undefined
      const draft = current === 'design' && preview !== undefined ? planPreview.safeParse(preview).data : undefined
      const result = await pool.query(`UPDATE jobs SET events=CASE
        WHEN events->-1->>'stage' = 'checking' THEN events
        WHEN events->-1->>'stage' = $3 AND ($4::text IS NULL OR events->-1->>'phase' = $4) THEN events
        WHEN kind='plan' AND $5::jsonb IS NOT NULL THEN events || $5::jsonb
        ELSE events || $2::jsonb END
        WHERE id=$1 AND status='running'`, [jobId, event(stage, current), stage, current ?? null,
          draft ? event(stage, current, draft) : null])
      return result.rowCount === 1
    },
    async job(owner: string, id: string, jobId: string) {
      const result = await pool.query<Job>('SELECT ' + jobs + ' FROM jobs WHERE id=$1 AND project_id=$2 AND EXISTS(SELECT 1 FROM projects WHERE id=$2 AND owner=$3)', [jobId, id, owner])
      if (!result.rows[0]) throw missing()
      return result.rows[0]
    },
    async heartbeat(jobId: string) {
      return (await pool.query("UPDATE jobs SET heartbeat_at=$2 WHERE id=$1 AND status='running'", [jobId, Date.now()])).rowCount === 1
    },
    async recover(olderThan: number) {
      await pool.query(`UPDATE content_requests r SET status='timeout' WHERE status='running' AND ${expired}`)
      await pool.query(`DELETE FROM content_requests WHERE status <> 'running' AND created_at < ${nowMs} - 86400000`)
      return (await pool.query(`UPDATE jobs SET status='failed', events=${terminalHistory} || $1::jsonb,
        notes='任务已中断，请重新发送。' WHERE status='running' AND COALESCE(heartbeat_at,created_at) < $2`, [event('failed'), olderThan])).rowCount
    },
    async version(owner: string, id: string, versionId: string) {
      return txn(async db => {
        await project(db, owner, id, false)
        const version = (await db.query<Version>('SELECT ' + versionFields + ' FROM versions WHERE project_id=$1 AND id=$2', [id, versionId])).rows[0]
        if (!version) throw missing()
        return exposeVersion(version)
      }, true)
    },
    async verify(owner: string, id: string, versionId: string, input: ReportInput): Promise<Report> {
      return txn(async db => {
        await project(db, owner, id, false)
        // Lock just the immutable version's report. Rechecking never changes the project revision.
        const stored = (await db.query<Pick<Version,'scenario' | 'previousScenario' | 'verification'>>(
          'SELECT verification, ' + scenarios + ' FROM versions WHERE project_id=$1 AND id=$2 FOR UPDATE',
          [id, versionId])).rows[0]
        if (!stored) throw missing()
        const last = stored.verification
        if (last?.runId === input.runId) {
          if (!isDeepStrictEqual(last, { ...input, at:last.at })) throw conflict()
          return last
        }
        if ((last?.runId ?? null) !== input.previousRunId) throw conflict('另一窗口已经保存检查结果。')
        function matches(item: Observation, rule: Scenario | null) {
          const steps = rule?.steps.length ?? 0
          if (item.step > steps || (item.result === 'ok' && (item.step !== steps || item.overflow == null))) return false
          if (['missing','disabled','mismatch'].includes(item.result) && item.step === 0) return false
          return true
        }
        const recheck = !!reopenPlan(stored.scenario)
        if (recheck !== (input.checker === 2 && input.reopen !== null) ||
            (last?.checker === 2 && input.checker === 1)) {
          throw new ApiError(400, 'INVALID_REQUEST', '重开检查与版本不匹配，请重新加载工作区。')
        }
        if (!matches(input.desktop, stored.scenario) || !matches(input.mobile, stored.scenario) ||
            !!input.previous !== !!stored.previousScenario || (input.previous && !matches(input.previous, stored.previousScenario))) {
          throw new ApiError(400, 'INVALID_REQUEST', '检查步骤与当前代码版本不匹配。')
        }
        const report = { ...input, at:Date.now() }
        await db.query('UPDATE versions SET verification=$3 WHERE project_id=$1 AND id=$2', [id,versionId,report])
        return report
      })
    },
    async restore(owner: string, id: string, versionId: string, baseId: string) {
      await txn(async db => {
        const p = await project(db, owner, id)
        if (p.activeId === versionId) return
        if (p.activeId !== baseId) throw conflict()
        await ensureIdle(db, id)
        const updated = await db.query(`UPDATE projects SET active_id=$2, revision=revision+1, updated_at=GREATEST(updated_at+1,$3)
          WHERE id=$1 AND EXISTS(SELECT 1 FROM versions WHERE project_id=$1 AND id=$2)`, [id, versionId, Date.now()])
        if (!updated.rowCount) throw missing()
      })
    },
    async edit(owner: string, id: string, input: EditFiles) {
      await txn(async db => {
        const p = await project(db, owner, id)
        const exists = await db.query(`SELECT 1 FROM versions v JOIN jobs j ON v.id=j.id WHERE v.id=$1 AND v.project_id=$2
          AND j.kind='edit' AND j.base_id=$3 AND v.files=$4::jsonb`, [input.id, id, input.baseId, input.files])
        if (exists.rowCount) return
        if (p.activeId !== input.baseId) throw conflict()
        await ensureIdle(db, id)
        const notes = '已保存手动修改的代码。'
        const inserted = await db.query(`INSERT INTO jobs(id,project_id,kind,base_id,instruction,status,events,notes,created_at)
          VALUES ($1,$2,'edit',$3,'手动编辑代码','complete',$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [input.id, id, input.baseId, event('complete'), notes, Date.now()])
        if (!inserted.rowCount) throw conflict()
        const base = await db.query('SELECT scenario, content_ai FROM versions WHERE project_id=$1 AND id=$2', [id, input.baseId])
        await saveVersion(db, p, input.id, { title:p.title, notes, files:input.files, scenario:base.rows[0].scenario }, base.rows[0].content_ai)
      })
    },
    async save(owner: string, id: string, input: SaveState): Promise<AppState> {
      return txn(async db => {
        const p = await project(db, owner, id)
        if (p.activeId !== input.versionId) throw conflict('预览版本已更新，请刷新后再操作。')
        await db.query('INSERT INTO app_data(project_id) VALUES ($1) ON CONFLICT DO NOTHING', [id])
        const result = await db.query<AppState>(`UPDATE app_data SET "values"=$2, revision=revision+1
          WHERE project_id=$1 AND revision=$3 RETURNING revision,"values"`, [id, input.values, input.revision])
        if (result.rows[0]) return result.rows[0]
        const same = await db.query<AppState>(`SELECT revision,"values" FROM app_data
          WHERE project_id=$1 AND revision=$2::bigint+1 AND "values"=$3::jsonb`, [id, input.revision, input.values])
        if (same.rows[0]) return same.rows[0]
        throw conflict('另一个窗口已更新应用数据。请重新载入预览。')
      })
    },
    async ping() { await pool.query('SELECT 1') },
    close: () => pool.end(),
  }
}

export type Store = Awaited<ReturnType<typeof openStore>>
