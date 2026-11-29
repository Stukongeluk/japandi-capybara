// "次 · Next": suggested next steps from what Claude worked on, and, for those
// who turn it on, their own Jira issues. Both are opt-in settings, off by
// default.
//
// What the suggestions are made from, and all that is sent to the model:
// the names of changed files, unfinished task-list steps, TODO/FIXME lines in
// the files Claude edited, and the first words of the last request. It goes to
// the same Claude the session already uses, through the session's own client,
// on the fastest and cheapest model (Haiku), capped at a few hundred tokens.

export type Suggestion = { title: string; why?: string }
export type JiraIssue = { key: string; summary: string; status?: string }

export type NextState = {
  suggestions: Suggestion[]
  isThinking: boolean
  updatedAt?: number
  note?: string
  jira: JiraIssue[]
  jiraNote?: string
}

export const NEXT_MODEL = 'haiku'
export const NEXT_MAX_TOKENS = 400
/** Suggestions refresh by themselves at most this often, and only after real work. */
export const NEXT_EVERY_MS = 30 * 60_000
/** Jira issues refresh at most this often. */
export const JIRA_EVERY_MS = 15 * 60_000

export type NextContext = {
  request?: string
  changedFiles: string[]
  diffStat?: string
  openSteps: string[]
  todos: string[]
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

export function nextPrompt(c: NextContext): { system: string; prompt: string } {
  const system =
    'You suggest a developer\'s next steps after a coding session. Reply with JSON only: an array of 3 to 5 objects ' +
    '{"title": string, "why": string}. A title is an imperative of at most 60 characters ("Add tests for the login form"); ' +
    'a why is at most 90 characters. Prefer concrete follow-ups the material shows: unfinished steps, TODOs, tests or docs ' +
    'for changed files. Never invent files or facts.'
  const parts = [
    c.request ? `Last request (start): ${clip(c.request, 300)}` : '',
    c.openSteps.length ? `Unfinished task-list steps:\n${c.openSteps.map(s => `- ${clip(s, 120)}`).join('\n')}` : '',
    c.changedFiles.length ? `Changed files:\n${c.changedFiles.slice(0, 25).map(f => `- ${f}`).join('\n')}` : '',
    c.diffStat ? `Change size:\n${clip(c.diffStat, 600)}` : '',
    c.todos.length ? `TODO notes in edited files:\n${c.todos.slice(0, 12).map(t => `- ${clip(t, 140)}`).join('\n')}` : '',
  ].filter(Boolean)
  return { system, prompt: parts.join('\n\n') || 'No details: suggest general follow-ups such as testing and documenting recent work.' }
}

export function parseSuggestions(text: string): Suggestion[] {
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((r): r is { title: unknown; why?: unknown } => typeof r === 'object' && r !== null && 'title' in r)
      .map(r => ({ title: clip(String(r.title), 70), why: typeof r.why === 'string' ? clip(r.why, 110) : undefined }))
      .filter(s => s.title.trim().length > 0)
      .slice(0, 5)
  } catch {
    return []
  }
}

export const TODO_LINE = /\b(TODO|FIXME|HACK|XXX)\b[:\s]*(.*)$/

/** Reads a connector's text answer as JSON, whichever block holds it. */
export function mcpJson(content: readonly { type: string; text?: string }[]): unknown {
  for (const block of content) {
    if (block.type !== 'text' || !block.text) continue
    try {
      return JSON.parse(block.text)
    } catch {
      // not JSON; try the next block
    }
  }
  return undefined
}

export function parseCloudId(value: unknown): string | undefined {
  const list = Array.isArray(value) ? value : (value as { resources?: unknown[] } | undefined)?.resources
  const first = Array.isArray(list) ? (list[0] as { id?: unknown } | undefined) : undefined
  return typeof first?.id === 'string' ? first.id : undefined
}

export function parseIssues(value: unknown): JiraIssue[] {
  const issues = (value as { issues?: unknown[] } | undefined)?.issues
  if (!Array.isArray(issues)) return []
  return issues
    .map(i => i as { key?: unknown; fields?: { summary?: unknown; status?: { name?: unknown } } })
    .filter(i => typeof i.key === 'string')
    .map(i => ({
      key: String(i.key),
      summary: clip(String(i.fields?.summary ?? ''), 80),
      status: typeof i.fields?.status?.name === 'string' ? i.fields.status.name : undefined,
    }))
    .slice(0, 8)
}
