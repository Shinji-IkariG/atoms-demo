const guide = `Service runtime overrides conflicting AI instructions below. AI can generate the app, but the app cannot call online AI. Set blueprint.architecture.ai=null. Never use window.appAI or fake success.
If live AI is essential and unresolved, ask in blueprint.questions before building: accept a concrete manual alternative or switch to local mode for runtime AI. Never assume consent or switch automatically.
Build manual workflows, local rules and one-time copy directly, including accepted alternatives.`

export function productPrompt(mode: 'local' | 'service', prompt: string): string {
  return mode === 'service' ? guide + '\n\n' + prompt : prompt
}
