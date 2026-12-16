import { Codex } from '@openai/codex-sdk'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function runCodex(
  prompt: string, outputSchema: object, signal: AbortSignal,
  onStart: () => void, credential: 'local' | 'service' = 'local',
  effort: 'low' | 'medium' | 'high' = 'low',
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'atoms-brief-'))
  try {
    const env: Record<string, string> = {
      PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
      HOME: credential === 'local' ? homedir() : dir, LANG: 'C.UTF-8',
    }
    if (credential === 'local' && process.env.CODEX_HOME) env.CODEX_HOME = process.env.CODEX_HOME
    if (credential === 'service' && !process.env.OPENAI_API_KEY) throw Error('missing_service_key')
    const codex = new Codex({
      codexPathOverride: fileURLToPath(new URL('./codex-exec.sh', import.meta.url)), env,
      apiKey: credential === 'service' ? process.env.OPENAI_API_KEY : undefined,
      config: {
        features: {
          shell_tool: false, unified_exec: false, view_image: false, apps: false,
          plugins: false, hooks: false, browser_use: false, in_app_browser: false,
          image_generation: false, js_repl: false, multi_agent: false,
        },
        project_doc_max_bytes: 0,
      },
    })
    const thread = codex.startThread({
      workingDirectory: dir, skipGitRepoCheck: true, sandboxMode: 'read-only', approvalPolicy: 'never',
      networkAccessEnabled: false, webSearchMode: 'disabled', model: process.env.CODEX_MODEL || undefined,
      modelReasoningEffort: effort,
    })
    const { events } = await thread.runStreamed(prompt, { signal, outputSchema })
    let text = ''
    let completed = false
    for await (const event of events) {
      if (event.type === 'turn.started') onStart()
      if (event.type === 'item.completed' && event.item.type === 'agent_message' &&
          (!event.item.phase || event.item.phase === 'final_answer')) text = event.item.text
      if (event.type === 'turn.completed') completed = true
      if (event.type === 'turn.failed') throw Error(event.error.message)
      if ((event.type === 'item.started' || event.type === 'item.completed') &&
          ['command_execution', 'mcp_tool_call', 'file_change', 'web_search', 'collab_tool_call', 'tool_call']
            .includes(event.item.type)) throw Error('tool_disallowed')
    }
    if (!text || !completed) throw Error('empty_response')
    return text
  } finally {
    await rm(dir, { recursive:true, force:true, maxRetries:3, retryDelay:150 }).catch(() => {
      console.error('Codex temporary directory cleanup incomplete')
    })
  }
}
