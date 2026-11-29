import type { EngineInterface, Register, ThemeCue, ThemeSetArgs, ThemeSound, ThemeStyle } from 'claude-code'

import { makeColors } from './make-colors.js'
import { buildScene, daypartAt, type PlanItem, type Stats, type Work } from './stats-scene.ts'
import { ART_COLUMNS, ART_ROWS, artCells } from './terminal-art.ts'
import {
  JIRA_EVERY_MS,
  NEXT_EVERY_MS,
  NEXT_MAX_TOKENS,
  NEXT_MODEL,
  TODO_LINE,
  mcpJson,
  nextPrompt,
  parseCloudId,
  parseIssues,
  parseSuggestions,
  type NextState,
} from './next.ts'

const ART_FRAME_MS = 500
let bandRequestId: string | undefined
// Whether a desktop or mobile app has drawn the room; until then (as in a
// terminal) there is no backdrop worth redrawing.
let backdropDrawn = false
// Machine readings wait for their own, slower redraw.
const STATS_REDRAW_MS = 30_000
let statsDirty = false
let lastStatsRedraw = 0
// The room as last sent, built with the clock held still, to skip redraws
// that would change nothing.
let lastScene = ''
// A click's reaction stays this long, then the room goes back to itself.
const REACTION_MS = 4_000
let reactionUntil = 0
// One-off sounds, swapped into the theme's own cues for a single moment:
// a chime for Claude's "done" when a task list is finished, and a gong for the
// next message sent after the 5-hour limit resets.
let chimePending = false
let gongPending = false
let lastFiveUsed: number | undefined
// Set once the session starts: sends the room now, outside the regular tick.
let redrawNow: (() => void) | undefined

const step = (n: number | undefined, by: number) => (n === undefined ? undefined : Math.round(n / by) * by)

// Rounds readings to the steps the room shows them in.
function quantize(p: Partial<Stats>): Partial<Stats> {
  return {
    cpu: step(p.cpu, 5),
    ramUsed: step(p.ramUsed, 0.5),
    ramTotal: p.ramTotal,
    gpu: p.gpu && {
      util: step(p.gpu.util, 5)!,
      memUsed: step(p.gpu.memUsed, 256)!,
      memTotal: p.gpu.memTotal,
      temp: step(p.gpu.temp, 2),
    },
  }
}
let artFrame = 0

const pct = (n: number) => `${Math.round(n)}%`
const pad2 = (n: number) => String(n).padStart(2, '0')

// The terminal band: a warm frame whose colour follows the hour, a title row,
// what Claude is doing, two rows of readings with small meters, and the next
// suggestion (or the quiet extras).
type Tone = { frame: string; accent: string; sky: string; icon: string; label: string }
const TONES: Record<string, Tone> = {
  dawn: { frame: '#d99a9a', accent: '#b4473a', sky: '#e8a0a0', icon: '✦', label: 'dawn' },
  day: { frame: '#c9a272', accent: '#8a4a32', sky: '#e8b13a', icon: '☀', label: 'day' },
  evening: { frame: '#d98a4a', accent: '#b4473a', sky: '#ef9a5a', icon: '◐', label: 'evening' },
  night: { frame: '#6a78a8', accent: '#c9a0d0', sky: '#c3cde2', icon: '☾', label: 'night' },
}
const meter = (p: number) => {
  const n = Math.max(0, Math.min(5, Math.round(p / 20)))
  return '▰'.repeat(n) + '▱'.repeat(5 - n)
}
type Seg = { mark: string; label: string; tail?: string; color: string }

function bandParts(s: Stats) {
  const w = s.work
  const current = w?.plan.find(p => p.status === 'in_progress')
  const done = w?.plan.filter(p => p.status === 'completed').length ?? 0
  const step = current ? `▸ ${current.content} (${done}/${w!.plan.length})` : ''
  const nowText = w ? (step ? `${step} · ${w.now}` : w.now) : 'Resting'
  const now = nowText.length > 76 ? `${nowText.slice(0, 75)}…` : nowText

  const machine: Seg[] = []
  if (s.ramUsed !== undefined && s.ramTotal) {
    const p = (s.ramUsed / s.ramTotal) * 100
    machine.push({ mark: '記憶', label: `RAM ${pct(p)}`, tail: meter(p), color: '#e8b13a' })
  }
  if (s.cpu !== undefined) machine.push({ mark: '香', label: `CPU ${pct(s.cpu)}`, tail: meter(s.cpu), color: '#b9a58a' })
  if (s.gpu) {
    const hot = s.gpu.temp !== undefined && s.gpu.temp >= 75
    machine.push({
      mark: '湯',
      label: `GPU ${pct(s.gpu.util)}${s.gpu.temp === undefined ? '' : ` ${Math.round(s.gpu.temp)}°`}`,
      tail: meter(s.gpu.util),
      color: hot ? '#e0604a' : '#7fb8b0',
    })
  }

  const claude: Seg[] = []
  const five = s.limits.find(l => l.kind === 'five_hour')
  const week = s.limits.find(l => l.kind === 'seven_day')
  if (five) {
    const left = Math.max(0, Math.min(5, 5 - Math.round(five.percentUsed / 20)))
    claude.push({ mark: '残花', label: `5h ${pct(five.percentUsed)}`, tail: '✿'.repeat(left) + '·'.repeat(5 - left), color: '#e8a0b4' })
  }
  if (week) claude.push({ mark: '', label: `7d ${pct(week.percentUsed)}`, color: '#e8a0b4' })
  if (s.context !== undefined) claude.push({ mark: '灯', label: `ctx ${pct(s.context)}`, tail: meter(s.context), color: '#f0c27a' })

  const extras: string[] = []
  if (five?.resetsAt) {
    const d = new Date(five.resetsAt)
    if (!Number.isNaN(d.getTime())) extras.push(`resets ${pad2(d.getHours())}:${pad2(d.getMinutes())}`)
  }
  for (const b of w?.background.slice(-2) ?? []) extras.push(`裏 ${b.label}`)

  return { now, machine, claude, extras: extras.join(' · ') }
}

// One long-lived process that prints a JSON line of machine stats every few
// seconds. On Windows it is PowerShell, with one CIM session reused for every
// reading (about four times cheaper than opening one each time). CIM classes are used so the names don't change with the Windows
// language; nvidia-smi is read when it is installed.
const STATS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$smi = (Get-Command nvidia-smi -ErrorAction SilentlyContinue).Source
$cim = New-CimSession
while ($true) {
  $cpu = (Get-CimInstance -CimSession $cim Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'").PercentProcessorTime
  $os = Get-CimInstance -CimSession $cim Win32_OperatingSystem
  $tot = [double]$os.TotalVisibleMemorySize; $free = [double]$os.FreePhysicalMemory
  $g = ''
  if ($smi) { $g = (& $smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits | Select-Object -First 1) }
  $o = [ordered]@{ cpu = [int]$cpu; ramUsed = [math]::Round(($tot - $free) / 1MB, 1); ramTotal = [math]::Round($tot / 1MB, 1); gpu = "$g" }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress))
  Start-Sleep -Seconds 10
}
`

// The backdrop is checked this often and redrawn only when something moved.
// Linux: /proc for CPU and memory, nvidia-smi or an AMD card's sysfs for the GPU.
const LINUX_SCRIPT = String.raw`
snap() { awk '/^cpu /{print $2+$3+$4+$5+$6+$7+$8+$9, $5+$6}' /proc/stat; }
prev=$(snap)
while :; do
  sleep 1
  cur=$(snap)
  set -- $prev $cur
  dt=$(( $3 - $1 )); di=$(( $4 - $2 ))
  if [ "$dt" -gt 0 ]; then cpu=$(( (100 * (dt - di)) / dt )); else cpu=0; fi
  prev=$cur
  mem=$(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} /^MemFree:/{f=$2} /^Buffers:/{b=$2} /^Cached:/{c=$2} END{if (a == "") a = f + b + c; printf "\"ramUsed\":%.1f,\"ramTotal\":%.1f", (t-a)/1048576, t/1048576}' /proc/meminfo)
  gpu=""
  if command -v nvidia-smi >/dev/null 2>&1; then
    gpu=$(nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null | head -n 1)
  else
    for d in /sys/class/drm/card*/device; do
      if [ -r "$d/gpu_busy_percent" ]; then
        u=$(cat "$d/gpu_busy_percent")
        mu=$(( $(cat "$d/mem_info_vram_used" 2>/dev/null || echo 0) / 1048576 ))
        mt=$(( $(cat "$d/mem_info_vram_total" 2>/dev/null || echo 0) / 1048576 ))
        t=""
        for h in "$d"/hwmon/hwmon*/temp1_input; do [ -r "$h" ] && t=$(( $(cat "$h") / 1000 )) && break; done
        gpu="$u, $mu, $mt, $t"
        break
      fi
    done
  fi
  printf '{"cpu":%s,%s,"gpu":"%s"}\n' "$cpu" "$mem" "$gpu"
  sleep 9
done
`

// macOS: top, vm_stat and ioreg (Apple Silicon GPU load; macOS gives no GPU temperature).
const MAC_SCRIPT = String.raw`
total=$(sysctl -n hw.memsize)
ps=$(sysctl -n hw.pagesize)
while :; do
  cpu=$(top -l 2 -n 0 -s 1 | awk '/CPU usage/{u=$3; s=$5} END{sub(/%/,"",u); sub(/%/,"",s); printf "%d", u+s}')
  used=$(vm_stat | awk -v ps="$ps" '/Pages active/{a=$3} /Pages wired down/{w=$4} /occupied by compressor/{c=$5} END{gsub(/[.]/,"",a); gsub(/[.]/,"",w); gsub(/[.]/,"",c); printf "%.1f", (a+w+c)*ps/1073741824}')
  ram=$(awk -v t="$total" 'BEGIN{printf "%.1f", t/1073741824}')
  gpu=""
  acc=$(ioreg -r -d 1 -w 0 -c IOAccelerator 2>/dev/null)
  util=$(printf '%s' "$acc" | grep -o '"Device Utilization %"=[0-9]*' | head -n 1 | cut -d= -f2)
  if [ -n "$util" ]; then
    gmem=$(printf '%s' "$acc" | grep -o '"In use system memory"=[0-9]*' | head -n 1 | cut -d= -f2)
    [ -z "$gmem" ] && gmem=0
    gpu="$util, $((gmem / 1048576)), $((total / 1048576)), "
  fi
  printf '{"cpu":%s,"ramUsed":%s,"ramTotal":%s,"gpu":"%s"}\n' "$cpu" "$used" "$ram" "$gpu"
  sleep 9
done
`

const REDRAW_MS = 5_000
// Background work drops off the scroll after this long without news.
const BACKGROUND_TTL_MS = 30 * 60_000

let stats: Stats = { limits: [] }
let dirty = false

let work: Work = { now: 'Resting', plan: [], background: [] }
const pendingAgents: string[] = []
const runningAgents = new Map<string, { label: string; since: number }>()
let shells: { label: string; since: number }[] = []

function setWork(patch: Partial<Work>): void {
  const now = Date.now()
  shells = shells.filter(s => now - s.since < BACKGROUND_TTL_MS)
  const background = [...shells, ...[...runningAgents.values()].map(a => ({ label: `agent: ${a.label}`, since: a.since }))].sort(
    (a, b) => a.since - b.since,
  )
  work = { ...work, ...patch, background }
  stats = { ...stats, work }
  dirty = true
}

const base = (p: unknown) => (typeof p === 'string' ? (p.split(/[\\/]/).pop() ?? p) : '')
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)

// A short line for what a tool call is doing.
function describe(tool: string, a: Record<string, unknown>): string | undefined {
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return str(a.description) ?? 'Running a command'
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return `Editing ${base(a.file_path ?? a.notebook_path)}`
    case 'Read':
      return `Reading ${base(a.file_path)}`
    case 'Grep':
    case 'Glob':
      return 'Searching files'
    case 'WebSearch':
    case 'WebFetch':
      return 'Looking things up'
    case 'Agent':
      return `Briefing an agent: ${str(a.description) ?? ''}`
    case 'Skill':
      return `Using skill ${str(a.skill) ?? ''}`
  }
  if (tool.startsWith('mcp__ccd_turn__') || tool === 'ToolSearch') return undefined
  if (tool.includes('Browser') || tool.includes('chrome')) return 'Working in the browser'
  const short = tool.split('__').pop() ?? tool
  return `Using ${short.replace(/_/g, ' ')}`
}

// Follows the app's task list as Claude updates it.
function updatePlan(a: Record<string, unknown>): void {
  let plan: PlanItem[] = work.plan.map(p => ({ ...p }))
  if (Array.isArray(a.items)) {
    plan = a.items
      .filter((i): i is { content: string; status?: string } => typeof i === 'object' && i !== null && typeof (i as { content?: unknown }).content === 'string')
      .map(i => ({
        content: i.content,
        status: i.status === 'completed' || i.status === 'in_progress' ? i.status : 'pending',
      }))
  }
  if (a.advance === true) {
    const cur = plan.findIndex(p => p.status === 'in_progress')
    if (cur >= 0) plan[cur]!.status = 'completed'
    const nextIdx = plan.findIndex(p => p.status === 'pending')
    if (nextIdx >= 0) plan[nextIdx]!.status = 'in_progress'
  }
  if (Array.isArray(a.done)) {
    for (const n of a.done) if (typeof n === 'number' && plan[n - 1]) plan[n - 1]!.status = 'completed'
  }
  if (typeof a.start === 'number' && plan[a.start - 1]) {
    for (const p of plan) if (p.status === 'in_progress') p.status = 'pending'
    plan[a.start - 1]!.status = 'in_progress'
  }
  setWork({ plan })
  celebrateIfFinished(plan)
}

// A finished task list of two or more steps earns a chime at Claude's "done".
function celebrateIfFinished(plan: readonly PlanItem[]): void {
  if (plan.length >= 2 && plan.every(p => p.status === 'completed') && !chimePending) {
    chimePending = true
    redrawNow?.()
  }
}

function parseStats(line: string): Partial<Stats> | undefined {
  try {
    const raw = JSON.parse(line) as { cpu?: number; ramUsed?: number; ramTotal?: number; gpu?: string }
    // "util, memUsed MiB, memTotal MiB, temp": temp may be empty (macOS has none).
    const parts = (raw.gpu ?? '').split(',').map(p => p.trim())
    const [util, memUsed, memTotal] = parts.slice(0, 3).map(Number)
    const temp = parts[3] ? Number(parts[3]) : NaN
    const gpu =
      [util, memUsed, memTotal].every(n => n !== undefined && Number.isFinite(n))
        ? { util: util!, memUsed: memUsed!, memTotal: memTotal!, temp: Number.isFinite(temp) ? temp : undefined }
        : undefined
    return { cpu: raw.cpu, ramUsed: raw.ramUsed, ramTotal: raw.ramTotal, gpu }
  } catch {
    return undefined
  }
}

// Light only: warm linen plaster, honey oak and afternoon sun.
const { theme, problems } = makeColors({
  label: 'Japandi Capybara',
  only: 'light',
  roles: { accent: '#3f5f7a', danger: '#b4473a', success: '#5d7d45', warning: '#b07a28', pro: '#8a5a78' },
  light: {
    gray: {
      anchors: {
        'surface-0': '#f1e9db',
        'surface-1': '#f6efe3',
        'surface-2': '#fbf7ef',
        'surface-3': '#fbf7ef',
        'text-primary': '#2d2620',
        'text-secondary': '#554b40',
        'text-muted': '#6b6054',
      },
    },
  },
})

const colors = {
  ...theme,
  inputs: {
    ...theme.inputs,
    light: {
      ...theme.inputs.light,
      'bg-user-message': '#f5ecdd',
      'text-user-message': '#2d2620',
      'bg-assistant-message': '#fdfaf4',
      'text-assistant-message': '#2d2620',
    },
  },
} as ThemeSetArgs['colors']

const STYLE: ThemeStyle = {
  Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 24 },
  Heading: { fontFamily: ['serif'], fontWeight: 'semibold', letterSpacing: 0.5 },
  // Washi card with a small vermilion hanko stamp in its corner.
  UserMessage: {
    color: 'text-user-message',
    backgroundColor: 'bg-user-message',
    paddingX: 18,
    paddingY: 12,
    shadow: { x: 0, y: 2, blur: 8, color: '#2b201414' },
    fill: {
      vector: {
        viewBox: 64,
        slice: 18,
        paths: [
          { d: 'M8 0H56Q64 0 64 8V56Q64 64 56 64H8Q0 64 0 56V8Q0 0 8 0Z', color: 'bg-user-message' },
          { d: 'M50 6H58V14H50Z', color: '#b4473a' },
          { d: 'M52 8H56V12H52Z', color: 'bg-user-message' },
        ],
      },
    },
  },
  // Rice paper with a slim oak edge along the left.
  AssistantMessage: {
    color: 'text-assistant-message',
    backgroundColor: 'bg-assistant-message',
    paddingLeft: 22,
    paddingRight: 18,
    paddingY: 14,
    shadow: { x: 0, y: 1, blur: 6, color: '#2b201410' },
    fill: {
      vector: {
        viewBox: 64,
        slice: 12,
        paths: [
          { d: 'M6 0H58Q64 0 64 6V58Q64 64 58 64H6Q0 64 0 58V6Q0 0 6 0Z', color: 'bg-assistant-message' },
          { d: 'M0 6Q0 0 6 0V64Q0 64 0 58Z', color: '#a07d58' },
        ],
      },
    },
  },
  ToolUse: { backgroundColor: 'surface-1', radius: 8, paddingX: 10 },
}

// A furin wind chime, a soft breeze and the trickle of the onsen.
const SOUND: ThemeSound = {
  ambience: {
    reverb: 0.4,
    layers: [
      { wave: 'brown', drone: true, gain: 0.12, filter: { type: 'lowpass', hz: 400, to: 700 } },
      { wave: 'sine', notes: ['D3', 'A3'], drone: true, gain: 0.05, tremolo: { hz: 0.1, depth: 0.4 } },
      { wave: 'bell', notes: ['D6', 'E6', 'G6', 'A6', 'B6'], scatter: 0.07, gain: 0.1, release: 3, pan: 0.4 },
      { wave: 'crackle', scatter: 0.5, gain: 0.04, filter: { type: 'bandpass', hz: 2500 }, release: 0.1, pan: 0.6 },
    ],
  },
  cues: {
    send: { layers: [{ wave: 'pink', gain: 0.35, filter: { type: 'bandpass', hz: 900 }, attack: 0.002, release: 0.08 }] },
    tool: { layers: [{ wave: 'triangle', notes: ['A5'], gain: 0.12, release: 0.1 }] },
    done: { reverb: 0.4, layers: [{ wave: 'bell', notes: ['D5', 'G5', 'A5'], step: 0.14, gain: 0.3, release: 1.6 }] },
    ask: { layers: [{ wave: 'bell', notes: ['E5', 'B5'], step: 0.2, gain: 0.28, release: 1.2 }] },
    error: { layers: [{ wave: 'triangle', notes: ['D4', 'A3'], step: 0.18, gain: 0.25, release: 0.6, glide: -2 }] },
    compact: { layers: [{ wave: 'pink', gain: 0.2, filter: { type: 'lowpass', hz: 1200, to: 300 }, attack: 0.3, release: 1.2 }] },
    // Left half of the room: a soft wooden note for the samurai's bow; right
    // half: the capybara's rising squeak.
    click: { layers: [{ wave: 'triangle', notes: ['A3', 'C4', 'D4', 'G5', 'A5', 'C6'], glide: 5, attack: 0.003, release: 0.16, gain: 0.35 }] },
  },
}

const CHIME: ThemeCue = {
  reverb: 0.5,
  layers: [{ wave: 'bell', notes: ['D5', 'F#5', 'A5', 'D6'], step: 0.12, gain: 0.32, release: 1.8 }],
}
const GONG: ThemeCue = {
  reverb: 0.6,
  layers: [
    { wave: 'bell', notes: ['D3', 'A3'], gain: 0.45, attack: 0.004, release: 3.5 },
    { wave: 'sine', notes: ['D2'], gain: 0.35, attack: 0.01, release: 4 },
    { wave: 'brown', gain: 0.15, filter: { type: 'lowpass', hz: 300 }, release: 1.2 },
  ],
}

// The theme's sound with any one-off cue swapped in.
function soundNow(base: ThemeSound | undefined): ThemeSound | undefined {
  if (!base || (!chimePending && !gongPending)) return base
  return {
    ...base,
    cues: { ...base.cues, ...(chimePending ? { done: CHIME } : {}), ...(gongPending ? { send: GONG } : {}) },
  }
}

const BASE: ThemeSetArgs = {
  colors,
  overrideColorScheme: 'light',
  backdrop: { scene: 'japandi-room', glass: { blur: 14, tint: '#fbf5ea', opacity: 0.5 } },
}

const NEXT_PANE = 'japandi-next'
let nextUp: NextState = { suggestions: [], isThinking: false, jira: [] }
let lastSuggestAt = 0
let lastJiraAt = 0
let cloudId: string | undefined
let lastRequest: string | undefined
let toolsThisTurn = 0
const editedFiles: string[] = []

// What the room's ema board shows: the top suggestion, how many, and (only a
// count) open Jira issues. Nothing when both settings are off.
function nextForRoom(): void {
  const hasAny = nextUp.suggestions.length > 0 || nextUp.jira.length > 0
  stats = {
    ...stats,
    next: hasAny ? { top: nextUp.suggestions[0]?.title, count: nextUp.suggestions.length, jira: nextUp.jira.length || undefined } : undefined,
  }
  dirty = true
}

// The Next settings, as the person set them in /config; register fills them in.
let wantsSuggestions = false
let wantsJira = false
let jiraServer = 'atlassian'
let jiraJql = ''

function redrawPane($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

async function readText($: EngineInterface, path: string) {
  try {
    const r = (await $.fs.read(path)) as unknown
    return typeof r === 'string' ? r : typeof (r as { text?: unknown })?.text === 'string' ? (r as { text: string }).text : ''
  } catch {
    return ''
  }
}

// Collects the little the model is shown: file names, open steps, TODOs.
async function gather($: EngineInterface) {
  const run = async (argv: string[]) => {
    try {
      const r = await $.process.run(argv, { timeoutMs: 5_000 })
      return r.exitCode === 0 ? r.stdout : ''
    } catch {
      return ''
    }
  }
  const changedFiles = (await run(['git', 'status', '--porcelain']))
    .split(/\r?\n/)
    .map(l => l.slice(3).trim())
    .filter(Boolean)
  const diffStat = (await run(['git', 'diff', '--stat'])).trim().split(/\r?\n/).slice(-1)[0]
  const todos: string[] = []
  for (const file of editedFiles.slice(-8)) {
    const text = await readText($, file)
    for (const line of text.split(/\r?\n/)) {
      const m = TODO_LINE.exec(line)
      if (m) todos.push(`${file.split(/[\\/]/).pop()}: ${m[1]} ${m[2] ?? ''}`.trim())
      if (todos.length >= 12) break
    }
  }
  const openSteps = work.plan.filter(p => p.status !== 'completed').map(p => p.content)
  return { request: lastRequest, changedFiles, diffStat, openSteps, todos }
}

async function refreshSuggestions($: EngineInterface, isAsked: boolean) {
  if (!wantsSuggestions || nextUp.isThinking) return
  nextUp = { ...nextUp, isThinking: true }
  redrawPane($)
  let note: string | undefined
  let suggestions = nextUp.suggestions
  try {
    const { system, prompt } = nextPrompt(await gather($))
    const r = await $.model.complete({ model: NEXT_MODEL, system, prompt, maxTokens: NEXT_MAX_TOKENS, timeoutMs: 30_000 })
    if (r.isAnswered) {
      const found = parseSuggestions(r.text)
      if (found.length > 0) suggestions = found
      else note = 'No clear next steps this time.'
    } else {
      note = 'Could not ask for suggestions just now.'
    }
  } catch {
    note = 'Could not ask for suggestions just now.'
  }
  lastSuggestAt = Date.now()
  nextUp = { ...nextUp, suggestions, isThinking: false, updatedAt: lastSuggestAt, note }
  nextForRoom()
  redrawPane($)
  if (!isAsked && suggestions.length > 0 && !note) $.ui.toast(`次 · ${suggestions.length} next steps ready: /next`)
}

// The person's own Jira issues, through their own Atlassian connector.
async function refreshJira($: EngineInterface) {
  if (!wantsJira) return
  const server = jiraServer
  lastJiraAt = Date.now()
  try {
    if (!cloudId) {
      const sites = await $.mcp.call(server, 'getAccessibleAtlassianResources', {})
      cloudId = parseCloudId(mcpJson(sites.content))
    }
    if (!cloudId) throw new Error('no Atlassian site found')
    const res = await $.mcp.call(server, 'searchJiraIssuesUsingJql', {
      cloudId,
      jql: jiraJql,
      maxResults: 8,
      fields: ['summary', 'status'],
    })
    if (res.isError) throw new Error('search refused')
    const jira = parseIssues(mcpJson(res.content))
    nextUp = { ...nextUp, jira, jiraNote: jira.length ? undefined : 'No matching issues.' }
  } catch {
    nextUp = { ...nextUp, jira: [], jiraNote: 'Jira is not reachable. Sign in to the Atlassian connector via /mcp, or check its name in /config.' }
  }
  nextForRoom()
  redrawPane($)
}

async function nextSessionStart($: EngineInterface) {
  await $.command.register({ name: 'next', description: 'Japandi: open 次 · Next, the suggested next steps (and your Jira issues, if turned on)' })
  if (wantsJira) void refreshJira($)
  if (wantsJira) {
    $.clock.every(JIRA_EVERY_MS, () => {
      if (Date.now() - lastJiraAt >= JIRA_EVERY_MS) void refreshJira($)
    })
  }
}

// At the end of a turn with real work: suggestions, at most every 30 minutes.
function nextTurnComplete($: EngineInterface) {
  if (wantsSuggestions && toolsThisTurn > 0 && Date.now() - lastSuggestAt >= NEXT_EVERY_MS) void refreshSuggestions($, false)
  toolsThisTurn = 0
}

export const register: Register = (on, options) => {
  wantsSuggestions = options.suggestions === true
  wantsJira = options.jira === true
  jiraServer = String(options.jiraServer || 'atlassian')
  jiraJql = String(options.jiraJql || 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC')

  on('command.run', { command: 'next' }, async $ => {
    await $.ui.open({ id: NEXT_PANE, title: '次 · Next' })
    void refreshSuggestions($, true)
    void refreshJira($)
    return { text: wantsSuggestions || wantsJira ? 'Opened 次 · Next.' : 'Opened 次 · Next. Suggestions and Jira are off; turn them on for japandi-capybara in /config.' }
  })

  on('prompt.submit', ($, e, next_) => {
    lastRequest = e.text.slice(0, 300)
    return next_(e)
  })

  // Notes the files Claude edits, for TODO lines in the suggestions.
  const nextToolCall = (tool: string, a: Record<string, unknown>) => {
    toolsThisTurn++
    const path = a.file_path ?? a.notebook_path
    if ((tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') && typeof path === 'string') {
      const i = editedFiles.indexOf(path)
      if (i >= 0) editedFiles.splice(i, 1)
      editedFiles.push(path)
      if (editedFiles.length > 20) editedFiles.shift()
    }
  }

  // The Next panel.
  on('ui.render', { component: 'Pane', requestId: NEXT_PANE }, ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const fill = (text: string) => () => void $.prompt.fill({ text })
    return (
      <Box flexDirection="column" paddingX={1} gap={1}>
        <Text weight="bold" color="#8a4a32">次 · Next steps</Text>
        {!wantsSuggestions && (
          <Text dimColor>Suggestions are off. Turn on "Suggest next steps" for japandi-capybara in /config. They use the fastest, cheapest model, after real work and at most every 30 minutes.</Text>
        )}
        {wantsSuggestions && nextUp.suggestions.length === 0 && !nextUp.isThinking && <Text dimColor>{nextUp.note ?? 'No suggestions yet. They come after Claude has worked, or press Refresh.'}</Text>}
        {nextUp.suggestions.map((sg, i) => (
          <Box flexDirection="column">
            <Box flexDirection="row" gap={1}>
              <Text>▸ {sg.title}</Text>
              <Button key={`use-${i}`} label="Use" onPress={fill(sg.title)} />
            </Box>
            {sg.why && <Text dimColor>  {sg.why}</Text>}
          </Box>
        ))}
        {wantsSuggestions && <Button key="refresh" label={nextUp.isThinking ? 'Thinking…' : 'Refresh'} onPress={() => void refreshSuggestions($, true)} />}
        {wantsJira && <Text weight="bold" color="#3f5f7a">課題 · Jira</Text>}
        {wantsJira && nextUp.jira.length === 0 && <Text dimColor>{nextUp.jiraNote ?? 'Looking for your issues…'}</Text>}
        {wantsJira &&
          nextUp.jira.map((j, i) => (
            <Box flexDirection="row" gap={1}>
              <Text color="#3f5f7a">{j.key}</Text>
              <Text>{j.summary}</Text>
              {j.status && <Text dimColor>({j.status})</Text>}
              <Button key={`jira-${i}`} label="Use" onPress={fill(`Work on ${j.key}: ${j.summary}`)} />
            </Box>
          ))}
      </Box>
    )
  })


  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))

    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }

    let set
    let look: ThemeSetArgs = { ...BASE, style: STYLE, sound: SOUND }
    try {
      set = await $.theme.set(look)
    } catch (error) {
      $.ui.log(`japandi-capybara: full look refused, retrying without style and sound: ${String(error)}`)
      look = BASE
      set = await $.theme.set(look)
    }

    if (!set.isDrawn) {
      $.ui.status(set.reason)
    }

    const started = await next(e)

    try {
      const usage = await $.session.usage()
      stats = { ...stats, limits: usage.rateLimits, context: usage.context.percent }
      lastFiveUsed = usage.rateLimits.find(l => l.kind === 'five_hour')?.percentUsed
    } catch {
      // no usage figures on this host
    }

    // Redraw the backdrop at most every five seconds, and only when something moved.
    // This app doesn't redraw a backdrop on $.ui.invalidate, so a changed room
    // is sent by setting the theme again under the other of two scene names,
    // which makes the app draw the backdrop afresh. Colors, style and sound are
    // unchanged, so only the room moves on.
    stats = { ...stats, daypart: daypartAt(new Date()) }
    let flip = false
    let busy = false
    //
    // A redraw repaints the whole room, so it is only sent when the room would
    // look different: the scene is built with the clock held still and
    // compared with the last one sent.
    const send = () => {
      if (!backdropDrawn || busy) return false
      const scene = buildScene(stats, 0)
      const key = `${scene}|${chimePending}|${gongPending}`
      if (key === lastScene) return true
      lastScene = key
      busy = true
      flip = !flip
      const backdrop = { ...(look.backdrop as { scene: string; glass?: object }), scene: flip ? 'japandi-room-b' : 'japandi-room' }
      void $.theme
        .set({ ...look, backdrop, ...(look.sound ? { sound: soundNow(look.sound) } : {}) } as ThemeSetArgs)
        .catch(error => $.ui.log(`japandi-capybara: redraw failed: ${String(error)}`, { to: 'debug' }))
        .finally(() => {
          busy = false
        })
      return true
    }
    redrawNow = () => {
      if (bandRequestId !== undefined) $.ui.invalidate('ui.render')
      if (!send()) dirty = true
    }

    // A click's reaction ends on its own, a second's check at a time.
    $.clock.every(1_000, () => {
      if (stats.reaction && Date.now() > reactionUntil) {
        stats = { ...stats, reaction: undefined }
        redrawNow?.()
      }
    })

    $.clock.every(REDRAW_MS, () => {
      // The light of the hour, by the person's own clock.
      const part = daypartAt(new Date())
      if (part !== stats.daypart) {
        stats = { ...stats, daypart: part }
        dirty = true
      }
      // Machine readings move the room at most every STATS_REDRAW_MS; what
      // Claude is doing (the scroll, the samurai) within REDRAW_MS.
      const now = Date.now()
      if (statsDirty && now - lastStatsRedraw >= STATS_REDRAW_MS) {
        statsDirty = false
        lastStatsRedraw = now
        dirty = true
      }
      if (dirty && !busy) {
        dirty = false
        // The terminal's band redraws the ordinary way.
        if (bandRequestId !== undefined) $.ui.invalidate('ui.render')
        send()
      }
    })

    // The terminal's pixel bath: repaint its cells a few times a second, with
    // no redraw of the band around it.
    $.clock.every(ART_FRAME_MS, () => {
      if (bandRequestId === undefined) return
      artFrame++
      void $.ui
        .blit({ requestId: bandRequestId, key: 'bath', cells: artCells(stats, artFrame) })
        .then(r => {
          if ('deny' in r && r.deny) bandRequestId = undefined
        })
        .catch(() => {
          bandRequestId = undefined
        })
    })

    // The stats child lives for the session; it ends with the module.
    void (async () => {
      try {
        // Pick the stats script for this operating system.
        const sys = (await $.session.machine()).sysname
        const argv = /^win|_nt|mingw|msys|cygwin/i.test(sys)
          ? ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', STATS_SCRIPT]
          : /darwin/i.test(sys)
            ? ['sh', '-c', MAC_SCRIPT]
            : ['sh', '-c', LINUX_SCRIPT]
        const child = $.process.spawn({
          argv,
        })
        let buffer = ''
        for await (const { stream, text } of child) {
          if (stream !== 'stdout') continue
          buffer += text
          let nl = buffer.indexOf('\n')
          while (nl >= 0) {
            const parsed = parseStats(buffer.slice(0, nl).trim())
            buffer = buffer.slice(nl + 1)
            if (parsed) {
              // Readings are rounded to what the room can show, so a CPU going
              // from 12% to 13% doesn't cost a redraw.
              const merged = { ...stats, ...quantize(parsed) }
              if (JSON.stringify(merged) !== JSON.stringify(stats)) {
                stats = merged
                statsDirty = true
              }
            }
            nl = buffer.indexOf('\n')
          }
        }
      } catch (error) {
        $.ui.log(`japandi-capybara: system stats unavailable: ${String(error)}`, { to: 'debug' })
      }
    })()

    void nextSessionStart($)
    return started
  })

  // The scroll: what Claude is doing, its task list, and background work.
  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      // The gong (on send) and the chime (on the last turn's end) have played.
      if (gongPending || chimePending) {
        gongPending = false
        chimePending = false
      }
      setWork({ now: 'Thinking…' })
    } else if (!runningAgents.has(e.agentId)) {
      runningAgents.set(e.agentId, { label: pendingAgents.shift() ?? 'subagent', since: Date.now() })
      setWork({})
    }
    return next(e)
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined) {
      nextTurnComplete($)
      setWork({ now: 'Resting · waiting for you' })
    } else if (runningAgents.delete(e.agentId)) {
      setWork({})
    }
    return next(e)
  })

  on('agent.spawn', ($, e, next) => {
    pendingAgents.push(e.description)
    if (pendingAgents.length > 8) pendingAgents.shift()
    return next(e)
  })

  on('tool.call', ($, e, next) => {
    try {
      const a = e as unknown as Record<string, unknown>
      if (e.agentId === undefined) {
        nextToolCall(e.tool, a)
        if (e.tool === 'mcp__ccd_turn__update_plan') updatePlan(a)
        else if (e.tool === 'mcp__ccd_turn__wrap_up') {
          const plan = work.plan.map(p => ({ ...p, status: 'completed' as const }))
          setWork({ plan })
          celebrateIfFinished(plan)
        }
        const line = describe(e.tool, a)
        if (line !== undefined) setWork({ now: line })
      }
      if ((e.tool === 'Bash' || e.tool === 'PowerShell') && a.run_in_background === true) {
        shells.push({ label: str(a.description) ?? 'command', since: Date.now() })
        setWork({})
      }
    } catch {
      // the scroll is decoration; never get in a tool's way
    }
    return next(e)
  })

  on('session.measure', ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      stats = { ...stats, limits: e.rateLimits }
      dirty = true
      // A fresh 5-hour window: the next message sent is greeted by a gong.
      const five = e.rateLimits.find(l => l.kind === 'five_hour')?.percentUsed
      if (five !== undefined && lastFiveUsed !== undefined && five < lastFiveUsed - 15) {
        gongPending = true
        redrawNow?.()
      }
      if (five !== undefined) lastFiveUsed = five
    }
    if (e.changed.includes('context')) {
      stats = { ...stats, context: e.context.percent }
      dirty = true
    }
    return next(e)
  })

  // A click on the bare room: the left half asks the samurai to bow, the right
  // half makes the capybara squeak. The app plays the matching click sound.
  // (Clicks on the backdrop need a current Claude Code; this event is unknown to
  // builds older than the one this theme is written for.)
  on('ui.pointer', ($, e, next) => {
    stats = { ...stats, reaction: e.x < 0.5 ? 'bow' : 'squeak' }
    reactionUntil = Date.now() + REACTION_MS
    redrawNow?.()
    return next(e)
  })

  // The terminal draws no theme, so it gets a band above the prompt instead:
  // the pixel bath beside three lines of the room's readings.

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) {
      return next(e)
    }
    bandRequestId = e.requestId
    const { Box, Text, Raster } = $.ui.resolve(e)
    const tone = TONES[stats.daypart ?? 'day'] ?? TONES.day!
    const parts = bandParts(stats)
    const top = nextUp.suggestions[0]?.title
    const seg = (x: { mark: string; label: string; tail?: string; color: string }) => (
      <Box flexDirection="row">
        {x.mark && <Text color={x.color}>{x.mark} </Text>}
        <Text>{x.label}</Text>
        {x.tail && <Text color={x.color}> {x.tail}</Text>}
      </Box>
    )

    return (
      <Box flexDirection="column" borderStyle="round" borderColor={tone.frame} paddingX={1}>
        <Box flexDirection="row">
          <Raster key="bath" columns={ART_COLUMNS} rows={ART_ROWS} cells={artCells(stats, artFrame)} />
          <Box flexDirection="column" marginLeft={2}>
            <Box flexDirection="row">
              <Text color={tone.accent} weight="bold">和室 </Text>
              <Text color="#b9a58a">japandi capybara · </Text>
              <Text color={tone.sky}>{tone.icon} {tone.label}</Text>
            </Box>
            <Box flexDirection="row">
              <Text color="#c9785a">今 </Text>
              <Text>{parts.now}</Text>
            </Box>
            <Box flexDirection="row" gap={3}>{parts.machine.map(seg)}</Box>
            <Box flexDirection="row" gap={3}>{parts.claude.map(seg)}</Box>
            {top ? (
              <Box flexDirection="row">
                <Text color="#7d9460">次 ▸ </Text>
                <Text>{top}</Text>
                <Text dimColor>   /next</Text>
              </Box>
            ) : (
              <Text dimColor>{parts.extras || ' '}</Text>
            )}
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') {
      return next(e)
    }
    if (!String(e.props.scene).startsWith('japandi-room')) {
      return next(e)
    }
    backdropDrawn = true
    lastScene = `${buildScene(stats, 0)}|${chimePending}|${gongPending}`

    const { Svg } = $.ui.resolve(e)

    return (
      <Svg
        source={buildScene(stats, Date.now() / 1000)}
        alt="A sunlit Japandi room: a samurai meditating beside incense, a round window, shoji screens, a swaying bonsai, sakura petals drifting, and two capybaras, one wearing a yuzu and one soaking in a hinoki tub"
        isInteractive
      />
    )
  })
}
