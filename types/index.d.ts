// The contract of what Crew keeps in `$.state`: the pane's view model and where the boss is in the pane. Self-contained
// by the engine's rule (no imports); `src/core/types.ts` passes these shapes on to the rest of the code.

export type Kind = 'order' | 'report' | 'ask' | 'reply' | 'tell' | 'escalate' | 'bounce' | 'nudge' | 'notice'

export type Phase = 'idle' | 'working' | 'queued' | 'waiting' | 'needs you' | 'paused' | 'elsewhere' | 'retrying'

export type SeatRow = {
  name: string
  kind: 'manager' | 'service' | 'custom'
  phase: Phase
  /** What it is doing, who it waits on, or why it needs the boss. */
  note: string
  model: string
  effort: string
  pending: number
  /** The boss put it on hold (the phase may still say something more urgent, e.g. `needs you`). */
  paused: boolean
  costUsd: number
  /** What it spent in the current calendar month, in US dollars. */
  monthUsd: number
  /** What it may spend in one calendar month, in US dollars; null = no limit. */
  limitUsd: number | null
  contextTokens: number
  /** How full its conversation is: a whole percentage of where the engine would compact it (the manager: of its window). Null when no window is known. */
  contextPercent: number | null
  /** Open work ids it has an order in. */
  work: string
  sessionId: string
  root: string
  /** Open items it owes an answer to, and ones it waits on, one line each. */
  owes: string[]
  waits: string[]
  /** The second button of its open row, by its state: `retry` and `resume` run it, `pause` holds it; '' = none (at its limit, and the manager). */
  action: 'retry' | 'resume' | 'pause' | ''
  /** A window of its own can be opened: it is not working, not at its limit and has no window. */
  canOpen: boolean
  /** Its `compact at` setting, a whole percentage; null = default. */
  compactAt: number | null
}

export type WorkRow = {
  id: string
  title: string
  open: boolean
  orders: number
  reported: number
  blocked: number
  messages: number
  budget: number
  paused: boolean
  costUsd: number
}

export type MailLine = { id: string; ts: number; from: string; to: string; kind: Kind; work: string; first: string }

export type View = {
  product: string
  office: string
  /** Why the office is not working; empty when it is. */
  halted: string
  /** The path of a member's window script, the file that opens its own session, `{name}` standing for the member's name; empty while the kind of machine is not known. */
  script: string
  rows: SeatRow[]
  works: WorkRow[]
  /** Newest last, at most 40. */
  mail: MailLine[]
}

/** Where the boss is in the pane: the tab, and the seat or work item whose detail is open ('' = none). */
export type PaneUi = { tab: 'team' | 'work' | 'mail'; seat: string; work: string }

declare module 'claude-code' {
  /**
   * Crew's own tools, by the names the engine gives them. Once Claude Code has written a list of the MCP tools a
   * session had connected, a tool name outside its lists is a type error; this is where the mod's own names join them.
   */
  interface McpToolInputs {
    mcp__crew__send: { [key: string]: unknown }
    mcp__crew__card: { [key: string]: unknown }
    mcp__crew__work: { [key: string]: unknown }
    mcp__crew__status: { [key: string]: unknown }
    mcp__crew__spend: { [key: string]: unknown }
  }

  interface PluginState {
    crew: {
      /** What the pane draws; the office replaces it whenever something changes. Null in a session with no crew. */
      view: Shaped<View | null>
      pane: Shaped<PaneUi>
      /** What tells this process's office from any other on the same folder; made at first use, kept across a hot reload. */
      nonce: Shaped<string>
    }
  }
}
