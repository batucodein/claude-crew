// What a real Claude Code (2.1.358, an account with an API key) answered to the question of src/io/models.ts, cut to the
// keys a reader may look at, with a made-up account beside them.

const model = (value: string, resolvedModel: string, description: string): Record<string, unknown> => ({ value, resolvedModel, displayName: value, description, supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] })

export const MODELS = [
  model('default', 'claude-opus-5-6', 'Use the default model (currently Opus 5.6) · $4/$20 per Mtok'),
  model('opus', 'claude-opus-5-6', 'Opus 5.6 · For complex work and everyday tasks · $4/$20 per Mtok'),
  model('fable', 'claude-fable-5-2', 'Fable 5.2 · For your toughest challenges · $8/$40 per Mtok'),
  model('sonnet', 'claude-sonnet-5-6', 'Sonnet 5.6 · Most efficient for simpler tasks · $2/$10 per Mtok'),
  model('haiku', 'claude-haiku-5-5', 'Haiku 5.5 · Fastest for quick answers · $0.10/$0.50 per Mtok'),
]

export const ACCOUNT = { email: 'someone@example.com', organization: 'Example' }

export const answerOf = (models: unknown): string => `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'models', response: { commands: [], models, account: ACCOUNT } } })}\n`

/** The question for the models: every office asks it once, beside whatever a test is about. */
export const asksModels = (argv: readonly string[]): boolean => argv.includes('--no-session-persistence') && argv.includes('--input-format') && !argv.includes('--session-id') && !argv.includes('--resume')
