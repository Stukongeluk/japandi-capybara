// Weaves live machine and Claude usage figures into the room, no gauges:
//   RAM    -> shoji panes glowing warm, filling from the bottom up
//   CPU    -> the samurai's incense: more wisps, rising faster, a brighter ember
//   GPU    -> steam from the hinoki tub: more puffs, rising faster
//   Claude -> sakura blossoms left on the branch; used ones fall onto the shelf
// Each figure is also written small, like brushwork, beside its object.

import type { SessionRateLimit } from 'claude-code'

import { SCENE } from './scene.ts'

/** GPU load %, memory in MiB, and temperature in °C where the system reports one. */
export type Gpu = { util: number; memUsed: number; memTotal: number; temp?: number }

export type Stats = {
  cpu?: number
  ramUsed?: number
  ramTotal?: number
  gpu?: Gpu
  limits: readonly SessionRateLimit[]
  work?: Work
  /** How full the conversation's context window is, 0 to 100. */
  context?: number
  /** The part of the day on the person's own clock. */
  daypart?: Daypart
  /** A short reaction to a click on the room. */
  reaction?: 'bow' | 'squeak'
  /** What the ema board shows, when suggestions or Jira are turned on. */
  next?: { top?: string; count: number; jira?: number }
}

export type Daypart = 'dawn' | 'day' | 'evening' | 'night'

/** Dawn 06–08, day 08–18, evening 18–21, night 21–06, by the local clock. */
export function daypartAt(date: Date): Daypart {
  const h = date.getHours()
  if (h >= 21 || h < 6) return 'night'
  if (h < 8) return 'dawn'
  if (h >= 18) return 'evening'
  return 'day'
}

export type PlanItem = { content: string; status: 'pending' | 'in_progress' | 'completed' }

// What the scroll shows: what Claude is doing now, the task list, and work
// started in the background (subagents and background commands).
export type Work = {
  now: string
  plan: readonly PlanItem[]
  background: readonly { label: string; since: number }[]
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)

// Splits a line into at most two rows of about `n` characters, at a space.
function wrap2(t: string, n: number): [string, string] {
  if (t.length <= n) return [t, '']
  const at = t.lastIndexOf(' ', n)
  const head = at > n / 2 ? t.slice(0, at) : t.slice(0, n)
  return [head, cut(t.slice(head.length).trim(), n)]
}

// A hanging kakejiku scroll beside the round window.
function scroll(w: Work | undefined): string {
  const work = w ?? { now: 'Resting', plan: [], background: [] }
  const [n1, n2] = wrap2(work.now, 30)
  const rows: string[] = []
  let y = 216
  const line = (cls: string, text: string, x = 474) => {
    rows.push(`<text class="lbl ${cls}" x="${x}" y="${y}">${esc(text)}</text>`)
  }

  line('lbl-w', n1)
  if (n2) {
    y += 21
    line('lbl-w', n2)
  }

  if (work.plan.length > 0) {
    y += 14
    rows.push(`<path class="scroll-rule" d="M474 ${y}H726"/>`)
    const doneCount = work.plan.filter(p => p.status === 'completed').length
    y += 20
    line('lbl-w scroll-h', `計画 Plan  ${doneCount}/${work.plan.length}`)
    const active = Math.max(0, work.plan.findIndex(p => p.status !== 'completed'))
    const start = Math.max(0, Math.min(active - 1, work.plan.length - 3))
    const shown = work.plan.slice(start, start + 3)
    for (const item of shown) {
      y += 21
      const mark = item.status === 'completed' ? '✓' : item.status === 'in_progress' ? '▸' : '・'
      const cls = item.status === 'completed' ? 'lbl-w scroll-done' : item.status === 'in_progress' ? 'lbl-w scroll-now' : 'lbl-w'
      line(cls, `${mark} ${cut(item.content, 30)}`)
    }
  }

  if (work.background.length > 0) {
    y += 14
    rows.push(`<path class="scroll-rule" d="M474 ${y}H726"/>`)
    y += 20
    line('lbl-w scroll-h', '裏 Background')
    for (const b of work.background.slice(-2)) {
      y += 21
      const d = new Date(b.since)
      line('lbl-w', `${pad(d.getHours())}:${pad(d.getMinutes())} ${cut(b.label, 24)}`)
    }
  }

  const bottom = Math.max(y + 22, 300)
  return `
    <g class="kakejiku">
      <path class="cord" stroke-width="1.5" d="M600 100L470 136M600 100L730 136"/>
      <circle class="frame" cx="600" cy="100" r="4"/>
      <rect class="scroll-mount" x="452" y="140" width="296" height="${bottom - 140}"/>
      <rect class="scroll-paper" x="460" y="152" width="280" height="${bottom - 164}"/>
      <rect class="scroll-rod" x="444" y="136" width="312" height="8" rx="4"/>
      <rect class="scroll-rod" x="444" y="${bottom - 2}" width="312" height="10" rx="5"/>
      <text class="lbl lbl-k" x="600" y="186" text-anchor="middle">今 · Now</text>
      ${rows.join('\n      ')}
    </g>`
}

const clamp = (n: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, n))
const pad = (n: number) => String(n).padStart(2, '0')
const pct = (n: number) => `${Math.round(n)}%`

const STATS_CSS = `
  .lbl { font-family: 'Yu Mincho', 'Hiragino Mincho ProN', 'Noto Serif JP', serif; fill: #4a3726; letter-spacing: 1px; }
  .lbl-k { font-size: 21px; fill: #8a4a32; }
  .lbl-v { font-size: 17px; }
  .lbl-s { font-size: 13px; fill: #6b5844; }
  .burn { fill: #6b4f33; opacity: 0.85; }
  .plaque { fill: #ecd9b6; stroke: #a88560; stroke-width: 2; }
  .lbl-w { font-size: 17px; }
  .scroll-mount { fill: #b9b08c; }
  .scroll-paper { fill: #fbf5e7; }
  .scroll-rod { fill: #6b4a35; }
  .scroll-rule { stroke: #c9b79a; stroke-width: 1; fill: none; }
  .scroll-h { fill: #8a4a32; }
  .scroll-now { fill: #2d2620; font-weight: 600; }
  .scroll-done { fill: #9a8a76; }
  .lit { fill: #f8d792; opacity: 0.55; animation: litpulse 9s ease-in-out infinite; }
  @keyframes litpulse { 0%, 100% { opacity: 0.45; } 50% { opacity: 0.7; } }
  .fallen { fill: #f2c6cf; }
  /* the bath heats with the GPU */
  .bubble { fill: #eef7f5; stroke: #9cc5c1; stroke-width: 1; opacity: 0; transform-box: fill-box; transform-origin: center; animation: bubble 3s ease-in infinite; }
  @keyframes bubble { 0% { transform: translateY(0px) scale(0.6); opacity: 0; } 20% { opacity: 0.9; } 90% { opacity: 0.8; } 100% { transform: translateY(-26px) scale(1.15); opacity: 0; } }
  .flush { fill: #e0604a; opacity: 0.3; }
  .drop { fill: #a9d8e6; animation: drip 2.4s ease-in infinite; }
  @keyframes drip { 0% { transform: translateY(0px); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateY(16px); opacity: 0; } }
  .eyewhite { fill: #ffffff; }
  .shock { stroke: #6b4f33; stroke-width: 3; stroke-linecap: round; fill: none; animation: shock 1.6s ease-in-out infinite; }
  @keyframes shock { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.9; } }
  .shiver { animation: shiver 0.7s ease-in-out infinite; }
  @keyframes shiver { 0%, 100% { transform: translateX(-1.5px); } 50% { transform: translateX(1.5px); } }
  .hot { fill: #b4473a !important; }
  /* outside the round window */
  .bird { stroke: #5a4a3c; stroke-width: 2.2; fill: none; stroke-linecap: round; }
  .birds { opacity: 0; animation: birds 26s linear infinite; }
  @keyframes birds { 0% { transform: translate(0px, 0px); opacity: 0; } 3% { opacity: 0.9; } 40% { transform: translate(240px, -20px); opacity: 0.9; } 43%, 100% { transform: translate(252px, -21px); opacity: 0; } }
  .flap { transform-box: fill-box; transform-origin: center; animation: flap 0.9s ease-in-out infinite alternate; }
  @keyframes flap { from { transform: scaleY(1); } to { transform: scaleY(0.35); } }
  /* heavier training */
  .dust { fill: #c9ab80; opacity: 0; transform-box: fill-box; transform-origin: center bottom; animation: dust 4.2s ease-out infinite; }
  @keyframes dust { 0%, 44% { opacity: 0; transform: scale(0.4); } 50% { opacity: 0.6; transform: scale(1); } 75%, 100% { opacity: 0; transform: scale(1.8); } }
  .speedfx { stroke: #c49a62; stroke-width: 3; stroke-linecap: round; animation: speedfx 1.9s ease-in-out infinite alternate; }
  @keyframes speedfx { from { opacity: 0.35; } to { opacity: 0.75; } }
  /* sword practice */
  .blade { fill: #e4e8ea; stroke: #9aa3a8; stroke-width: 1; }
  .swing { transform-origin: 0px 0px; animation: cut 4.2s infinite; }
  @keyframes cut {
    0%, 30% { transform: rotate(-8deg); animation-timing-function: ease-out; }
    40% { transform: rotate(-22deg); animation-timing-function: cubic-bezier(.8,0,.2,1); }
    47% { transform: rotate(118deg); animation-timing-function: ease-out; }
    52%, 70% { transform: rotate(112deg); animation-timing-function: ease-in-out; }
    92%, 100% { transform: rotate(-8deg); }
  }
  .smear-arc { fill: #fffaf0; opacity: 0; animation: smeararc 4.2s infinite; }
  @keyframes smeararc { 0%, 41% { opacity: 0; } 46% { opacity: 0.6; } 56%, 100% { opacity: 0; } }
  .kata { animation: dip 4.2s infinite; }
  @keyframes dip { 0%, 42% { transform: translateY(0px); } 48%, 66% { transform: translateY(4px); } 90%, 100% { transform: translateY(0px); } }
`

// The blossom spots along the branches, the first ones the last to fall.
const BLOSSOMS: readonly [number, number, number][] = [
  [470, 456, 9], [518, 510, 8], [520, 420, 9], [392, 480, 8], [450, 480, 7],
  [500, 436, 8], [492, 500, 7], [404, 508, 7], [535, 430, 6], [487, 446, 6],
  [462, 497, 6], [428, 515, 6], [510, 428, 5], [400, 494, 5],
]
const FALLEN_SPOTS: readonly [number, number][] = [
  [448, 686], [462, 688], [372, 687], [476, 686], [358, 688], [441, 689], [470, 689],
  [350, 686], [455, 685], [366, 689], [482, 688], [344, 688], [436, 686], [378, 685],
]

function blossoms(usedPct: number | undefined): string {
  const left = usedPct === undefined ? BLOSSOMS.length : Math.round(((100 - clamp(usedPct)) / 100) * BLOSSOMS.length)
  const on = BLOSSOMS.slice(0, left)
  const bloom = on.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')
  const centres = on.filter(([, , r]) => r >= 7).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')
  return `<g class="bloom">${bloom}</g><g class="bloom-c">${centres}</g>`
}

function fallen(usedPct: number | undefined): string {
  if (usedPct === undefined) return ''
  const n = BLOSSOMS.length - Math.round(((100 - clamp(usedPct)) / 100) * BLOSSOMS.length)
  return FALLEN_SPOTS.slice(0, n)
    .map(([x, y], i) => `<ellipse class="fallen" cx="${x}" cy="${y}" rx="5" ry="2" transform="rotate(${(i * 37) % 60 - 30} ${x} ${y})"/>`)
    .join('')
}

// 36 shoji panes, bottom row first, left panel then right.
function shojiCells(ramPct: number | undefined): string {
  if (ramPct === undefined) return ''
  const xs = [[1152, 1217, 1281, 1346], [1354, 1419, 1483, 1548]] as const
  const ys = [82, 160, 238, 316, 394, 472, 548]
  const cells: string[] = []
  for (let row = 5; row >= 0; row--) {
    for (const edges of xs) {
      for (let c = 0; c < 3; c++) {
        const x0 = edges[c]! + 2
        const x1 = edges[c + 1]! - 2
        const y0 = ys[row]! + 2
        const y1 = ys[row + 1]! - 2
        cells.push(`<rect class="lit" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" style="animation-delay:-${(cells.length * 1.3) % 9}s"/>`)
      }
    }
  }
  return cells.slice(0, Math.round((clamp(ramPct) / 100) * cells.length)).join('')
}

function incense(cpu: number | undefined): string {
  const load = clamp(cpu ?? 0)
  const n = 1 + Math.round((load / 100) * 4)
  const dur = (6 - load * 0.025).toFixed(2)
  const wisps: string[] = []
  for (let i = 0; i < n; i++) {
    const sway = i % 2 === 0 ? 1 : -1
    wisps.push(
      `<path class="smoke wisp" stroke-width="${(2.6 - i * 0.2).toFixed(1)}" style="animation-duration:${dur}s;animation-delay:-${((i * Number(dur)) / n).toFixed(2)}s" d="M132 822C${132 - 6 * sway} 812 ${132 + 8 * sway} 804 132 794C${132 - 6 * sway} 786 ${132 + 4 * sway} 780 133 772"/>`,
    )
  }
  const glow = (0.55 + (load / 100) * 0.45).toFixed(2)
  return `<circle class="ember" cx="132" cy="826" r="${(2.2 + load / 50).toFixed(1)}" opacity="${glow}"/>${wisps.join('')}`
}

// 0 relaxed soak, 1 warm (under 75°), 2 boiling (under 83°), 3 climbing out.
export function heatTier(temp: number | undefined): 0 | 1 | 2 | 3 {
  if (temp === undefined || temp < 65) return 0
  if (temp < 75) return 1
  if (temp < 83) return 2
  return 3
}

const HEAD = 'M8 50C4 26 28 6 60 8C86 10 98 28 96 50C94 70 72 80 44 78C24 76 10 66 8 50Z'
const DROP = (x: number, y: number, delay: number) =>
  `<path class="drop" style="animation-delay:-${delay}s" d="M${x} ${y}c4 6 6 10 6 13a6 6 0 0 1-12 0c0-3 2-7 6-13z"/>`

// The soaking capybara, drawn for its tier; it replaces the scene's own.
export function isWorking(w: Work | undefined): boolean {
  return w !== undefined && !w.now.startsWith('Resting')
}

// The samurai standing on his cushion, practising a slow overhead cut: raise,
// a small anticipation lift, a fast strike with a smear arc, a held follow
// through, then a calm return. Arms and sword turn about the shoulders.
// Drawn a third larger than his seated self, standing on the same cushion.
const TRAINING = `<g transform="translate(262 884) scale(1.35) translate(-262 -884)"><g class="kata">
      <path class="hakama" d="M224 790L300 790L324 880H200Z"/>
      <path class="hakama-l" stroke-width="2" d="M262 806V880M236 808L226 876M288 808L298 876"/>
      <path class="haori" d="M228 730C236 718 288 718 296 730L306 798H218Z"/>
      <path class="inner" d="M248 722L262 756L276 722Z"/>
      <path class="haori-d" d="M244 724L262 766L254 766L238 730Z"/>
      <path class="haori-d" d="M280 724L262 766L270 766L286 730Z"/>
      <rect class="skin-d" x="254" y="700" width="16" height="22" rx="4"/>
      <ellipse class="skin" cx="262" cy="694" rx="19" ry="22"/>
      <path class="hair" d="M243 692C239 666 285 666 281 692C277 680 247 680 243 692Z"/>
      <rect class="hair" x="256" y="660" width="12" height="15" rx="5"/>
      <rect class="hband" x="243" y="681" width="38" height="5" rx="2"/>
      <path class="tails hband" d="M280 682C292 681 302 689 314 685L312 691C300 695 290 689 280 688Z"/>
      <path class="tails t2 hband" d="M280 685C290 689 296 699 308 701L304 706C294 703 286 695 279 690Z"/>
      <path class="ink-s" stroke-width="2.2" d="M251 694h8M266 694h8"/>
      <path class="ink-s" stroke-width="1.6" d="M257 708h10" opacity="0.6"/>
      <g transform="translate(262 740)">
        <path class="smear-arc" d="M39 -201A205 205 0 0 1 142 147L104 108A150 150 0 0 0 29 -147Z"/>
        <g class="swing">
          <path class="haori-d" d="M-20 2L2 -60L14 -56L20 6Z"/>
          <circle class="skin" cx="8" cy="-62" r="7"/>
          <path class="tsuka" stroke-width="7" d="M8 -56L14 -90"/>
          <ellipse class="tsuba" cx="14" cy="-90" rx="9" ry="3.5" transform="rotate(-11 14 -90)"/>
          <path class="blade" d="M12 -92L16 -93L42 -200L38 -204Z"/>
        </g>
      </g>
    </g></g>`

function soaker(tier: 0 | 1 | 2 | 3): string {
  const body = tier === 3 ? 'M0 70C-6 40 16 20 50 18C80 16 100 30 104 56L106 124H0Z' : 'M0 70C-6 40 16 20 50 18C80 16 100 30 104 56L106 80H0Z'
  const base = `
        <path class="capy-d" d="${body}"/>
        <path class="capy" d="${HEAD}"/>
        <path class="snout" d="M8 44C6 32 16 24 28 26C34 34 34 52 30 62C18 62 10 56 8 44Z"/>
        <ellipse class="ink" cx="15" cy="38" rx="3" ry="2"/>
        <ellipse class="capy-d" cx="82" cy="12" rx="7" ry="6"/>`
  const towel = '<path class="towel" d="M40 8C46 -4 74 -6 84 6L80 12C70 4 52 4 44 12Z"/>'

  if (tier <= 1) {
    const blush = tier === 1 ? '<ellipse class="blush" cx="48" cy="48" rx="10" ry="5" style="opacity:0.75"/>' : '<ellipse class="blush" cx="48" cy="48" rx="7" ry="4"/>'
    return `<g class="float" clip-path="url(#tubclip)"><g transform="translate(70 0)">${base}
        <path class="ink-s" stroke-width="2.5" d="M44 34q6 4 12 0"/>
        ${blush}${towel}</g></g>`
  }

  if (tier === 2) {
    return `<g class="float" clip-path="url(#tubclip)"><g transform="translate(70 0)">${base}
        <path class="flush" d="${HEAD}"/>
        <path class="ink-s" stroke-width="2.5" d="M43 30l9 5l-9 5"/>
        <ellipse class="blush" cx="48" cy="50" rx="11" ry="5" style="opacity:0.85"/>
        <path class="towel" transform="rotate(32 84 8)" d="M40 8C46 -4 74 -6 84 6L80 12C70 4 52 4 44 12Z"/>
        ${DROP(98, 14, 0)}</g></g>`
  }

  // Halfway out of the tub, wide-eyed, paws on the rim; the towel left behind.
  return `<g clip-path="url(#tubclip)"><g class="shiver"><g transform="translate(70 -38)">${base}
        <path class="flush" d="${HEAD}" style="opacity:0.4"/>
        <circle class="eyewhite" cx="50" cy="33" r="6.5"/><circle class="ink" cx="52" cy="34" r="2.8"/>
        
        <ellipse class="ink" cx="24" cy="54" rx="3" ry="4"/>
        <ellipse class="blush" cx="44" cy="52" rx="11" ry="5" style="opacity:0.9"/>
        <path class="shock" d="M2 8L-12 0M-2 26L-16 24M104 10L118 2M106 28L120 28"/>
        <ellipse class="capy-d" cx="22" cy="116" rx="13" ry="8"/>
        <ellipse class="capy-d" cx="92" cy="116" rx="13" ry="8"/>
        ${DROP(100, 6, 0)}${DROP(2, 14, 1.2)}</g></g></g>
    <path class="towel" d="M214 72C220 64 246 64 252 72L250 78H216Z"/>`
}

function bubbles(tier: 0 | 1 | 2 | 3): string {
  if (tier === 0) return ''
  const n = [0, 3, 7, 12][tier]!
  const dur = [0, 3, 2, 1.4][tier]!
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const x = 12 + ((i * 61) % 236)
    const r = 2.5 + ((i * 3) % 3)
    out.push(`<circle class="bubble" cx="${x}" cy="86" r="${r}" style="animation-duration:${dur}s;animation-delay:-${((i * dur) / n).toFixed(2)}s"/>`)
  }
  return out.join('')
}

function steam(gpu: Gpu | undefined): string {
  const load = clamp(gpu?.util ?? 0)
  const n = 1 + Math.round((load / 100) * 5)
  const dur = (7 - load * 0.03).toFixed(2)
  const puffs: string[] = []
  for (let i = 0; i < n; i++) {
    const x = 30 + ((i * 47) % 180)
    const r = 12 + ((i * 5) % 8)
    puffs.push(
      `<g class="puff" style="animation-duration:${dur}s;animation-delay:-${((i * Number(dur)) / n).toFixed(2)}s"><circle class="steam" cx="${x}" cy="20" r="${r}"/><circle class="steam" cx="${x + 17}" cy="10" r="${r - 5}"/></g>`,
    )
  }
  return puffs.join('')
}

function resetTime(iso: string | undefined): string {
  if (iso === undefined) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `resets ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function labels(s: Stats) {
  const five = s.limits.find(l => l.kind === 'five_hour')
  const week = s.limits.find(l => l.kind === 'seven_day')
  const limitLine = [five && `5h ${pct(five.percentUsed)}`, week && `7d ${pct(week.percentUsed)}`].filter(Boolean).join('  ·  ') || 'waiting for a reply'

  // Hangs over the top of the round window, inside the band every width shows.
  const plaque = `
    <path class="cord" stroke-width="1.5" d="M270 70L170 112M270 70L370 112"/>
    <circle class="frame" cx="270" cy="70" r="4"/>
    <rect class="plaque" x="130" y="110" width="280" height="84" rx="6"/>
    <text class="lbl lbl-k" x="270" y="138" text-anchor="middle">残花 · Claude</text>
    <text class="lbl lbl-v" x="270" y="163" text-anchor="middle">${limitLine}</text>
    <text class="lbl lbl-s" x="270" y="183" text-anchor="middle">${[resetTime(five?.resetsAt), s.context === undefined ? '' : `ctx ${pct(s.context)}`].filter(Boolean).join('  ·  ')}</text>`

  // Burned into the front of the bonsai shelf, well inside the room, so an
  // open sidebar of any width never covers it.
  const cpu = s.cpu === undefined ? '' : `
    <text class="lbl lbl-k burn" x="344" y="711" style="fill:#6b4f33;font-size:19px">香</text>
    <text class="lbl lbl-v burn" x="368" y="710" style="fill:#5a4128">CPU ${pct(s.cpu)}</text>`

  const ram = s.ramUsed === undefined || s.ramTotal === undefined ? '' : `
    <text class="lbl lbl-k" x="1270" y="592">記憶</text>
    <text class="lbl lbl-v" x="1318" y="590">RAM ${s.ramUsed.toFixed(1)} / ${s.ramTotal.toFixed(0)} GB</text>`

  const g = s.gpu
  const gpu = g === undefined ? '' : `
    <text class="lbl lbl-k burn" x="1352" y="774" style="fill:#6b4f33">湯</text>
    <text class="lbl lbl-v burn" x="1380" y="772" style="fill:#5a4128">GPU ${pct(g.util)}${g.temp === undefined ? '' : ` · <tspan${heatTier(g.temp) >= 2 ? ' class="hot"' : ''}>${Math.round(g.temp)}°</tspan>`}</text>
    <text class="lbl lbl-s burn" x="1380" y="787" style="fill:#5a4128">${(g.memUsed / 1024).toFixed(1)} / ${(g.memTotal / 1024).toFixed(0)} GB</text>`

  return { plaque, cpu, ram, gpu }
}

// On a tall screen the chat covers the middle of the room, where the labels
// sit. There, a narrow tanzaku strip hangs at the right edge of what is
// visible, its stats written top to bottom. Hidden on wider screens.
const RIBBON_W = 34
function ribbon(s: Stats): string {
  const five = s.limits.find(l => l.kind === 'five_hour')
  const week = s.limits.find(l => l.kind === 'seven_day')
  const ram = s.ramUsed !== undefined && s.ramTotal ? `記憶 RAM ${pct((s.ramUsed / s.ramTotal) * 100)}` : ''
  const cpu = s.cpu !== undefined ? `香 CPU ${pct(s.cpu)}` : ''
  const g = s.gpu
  const gpu = g ? `湯 GPU ${pct(g.util)}${g.temp === undefined ? '' : ` ${Math.round(g.temp)}°`}` : ''
  const limit = five || week ? `残花 ${[five && `5h ${pct(five.percentUsed)}`, week && `7d ${pct(week.percentUsed)}`].filter(Boolean).join(' ')}` : ''
  const ctx = s.context !== undefined ? `灯 ctx ${pct(s.context)}` : ''
  const done = s.work?.plan.filter(p => p.status === 'completed').length ?? 0
  const total = s.work?.plan.length ?? 0
  const now = s.work ? `今 ${cut(s.work.now, 24)}${total ? ` ${done}/${total}` : ''}` : ''
  const col1 = [ram, cpu, gpu].filter(Boolean).join('　・　')
  const col2 = [limit, ctx, now].filter(Boolean).join('　・　')
  if (!col1 && !col2) return ''
  const len = Math.max(col1.length, col2.length) * 10.5 + 40
  // One rule per sliver of aspect ratio: the visible right edge is at 800 + 500 × aspect.
  const rules: string[] = []
  for (let k = 40; k >= 14; k--) {
    const x = (800 + 500 * ((k - 1) / 40) - RIBBON_W - 6).toFixed(0)
    rules.push(`@media (max-aspect-ratio: ${k}/40) { .ribbon { display: inline; transform: translate(${x}px, 34px); } }`)
  }
  return `
<style>
  .ribbon { display: none; }
  .ribbon-paper { fill: #fbf5e7; stroke: #c9b79a; stroke-width: 0.8; }
  .ribbon-text { font-family: 'Yu Mincho', 'Hiragino Mincho ProN', 'Noto Serif JP', serif; font-size: 10.5px; fill: #3d3026; writing-mode: vertical-rl; text-orientation: mixed; letter-spacing: 0.5px; }
  ${rules.join('\n  ')}
</style>
<g class="ribbon">
  <rect class="scroll-rod" x="-3" y="0" width="${RIBBON_W + 6}" height="5" rx="2.5"/>
  <rect class="ribbon-paper" x="0" y="4" width="${RIBBON_W}" height="${len.toFixed(0)}"/>
  <rect class="hband" x="${RIBBON_W / 2 - 1}" y="${(len + 4).toFixed(0)}" width="2" height="14"/>
  <text class="ribbon-text" x="${RIBBON_W - 10}" y="20">${esc(col1)}</text>
  <text class="ribbon-text" x="10" y="20">${esc(col2)}</text>
</g>`
}

function must(s: string, anchor: string | RegExp): void {
  if (typeof anchor === 'string' ? !s.includes(anchor) : !anchor.test(s)) {
    throw new Error(`scene anchor missing: ${String(anchor)}`)
  }
}

// Each redraw is a fresh document, so every animation would start over. Offset
// every delay by the wall clock so motion carries on where it was.
function keepPhase(svg: string, nowSec: number): string {
  const t = nowSec % 86400
  return svg
    .replace(/animation-delay:\s*(-?[\d.]+)s/g, (_m, d: string) => `animation-delay:${(Number(d) - t).toFixed(2)}s`)
    .replace(/animation: ([\w-]+) ([\d.]+)s /g, (_m, name: string, dur: string) => `animation: ${name} ${dur}s ${(-t).toFixed(2)}s `)
}

const hexToRgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
function lerpHex(stops: readonly [number, string][], t: number): string {
  let i = 0
  while (i < stops.length - 2 && t > stops[i + 1]![0]) i++
  const [t0, c0] = stops[i]!
  const [t1, c1] = stops[i + 1]!
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))
  const a = hexToRgb(c0)
  const b = hexToRgb(c1)
  return `#${a.map((v, k) => Math.round(v + (b[k]! - v) * f).toString(16).padStart(2, '0')).join('')}`
}

// Morning sky with the whole limit left, sunset as it runs out.
const SKY: readonly [number, string][] = [[0, '#f8e6cf'], [60, '#f6d3b2'], [100, '#efa98a']]
const SUN: readonly [number, string][] = [[0, '#f6c27c'], [100, '#ec8456']]
const NIGHT_SKY: readonly [number, string][] = [[0, '#22304a'], [100, '#46305a']]
const NIGHT_STARS = [[150, 190], [205, 160], [262, 205], [395, 175], [180, 255], [420, 240], [300, 150]]
  .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.4 : 2}" fill="#f6efdc" opacity="${i % 2 ? 0.6 : 0.9}"/>`)
  .join('')

const pagoda = (fill: string) => `<g fill="${fill}"><rect x="287" y="262" width="6" height="30"/><path d="M276 292h28l-4-5h-20zM279 282h22l-3-4h-16zM282 273h16l-3-4h-10zM289.5 258h1v-6h-1z"/></g>`
const BIRDS = `<g transform="translate(80 205) scale(1.7)"><g class="birds">${[
  [0, 0, 1],
  [18, 9, 0.8],
  [34, -4, 0.9],
]
  .map(([x, y, k], i) => `<g transform="translate(${x} ${y}) scale(${k})"><path class="bird flap" style="animation-delay:-${(i * 0.3).toFixed(1)}s" d="M0 0q5 -6 10 0q5 -6 10 0"/></g>`)
  .join('')}</g></g>`

// The samurai's practice follows the CPU: calm, heavy (sweat and dust), all-out (speed lines).
function training(cpu: number | undefined): { markup: string; css: string } {
  const load = cpu ?? 0
  const tier = load < 55 ? 0 : load < 80 ? 1 : 2
  if (tier === 0) return { markup: TRAINING, css: '' }
  const dur = tier === 1 ? 2.8 : 1.9
  const dust = `<ellipse class="dust" cx="208" cy="878" rx="24" ry="8"/><ellipse class="dust" cx="318" cy="878" rx="24" ry="8"/>`
  const lines =
    tier === 2
      ? [-160, -130, -100, -70, -40, -15, 200, 225]
          .map(deg => {
            const r = (deg * Math.PI) / 180
            const c = Math.cos(r)
            const sn = Math.sin(r)
            return `M${(262 + c * 120).toFixed(0)} ${(770 + sn * 120).toFixed(0)}L${(262 + c * 215).toFixed(0)} ${(770 + sn * 215).toFixed(0)}`
          })
          .join('')
      : ''
  const behind = `${lines ? `<path class="speedfx" d="${lines}"/>` : ''}${dust}`
  const sweat = `${DROP(282, 668, 0)}${DROP(236, 672, 1.1)}`
  const markup = TRAINING.replace('<g class="kata">', `${behind}<g class="kata">`).replace(/<\/g><\/g>$/, `${sweat}</g></g>`)
  const css = `  .swing, .smear-arc, .kata, .dust { animation-duration: ${dur}s !important; }\n  .smear-arc { fill: #ffffff; }\n${tier === 2 ? '  .tails { animation-duration: 1.2s !important; }\n' : ''}`
  return { markup, css }
}

// The light of the hour over the whole room. At night the lantern is the
// light: the shade is clear around it and deepens toward the edges.
function daylight(part: Daypart | undefined): string {
  const tint: Record<Daypart, [string, number, number]> = {
    dawn: ['#e89a9a', 0.06, 0.14],
    day: ['#000000', 0, 0],
    evening: ['#b8612a', 0.12, 0.32],
    night: ['#1c1830', 0.12, 0.58],
  }
  const [color, inner, outer] = tint[part ?? 'day']
  if (outer === 0) return ''
  return `
<defs><radialGradient id="hourlight" gradientUnits="userSpaceOnUse" cx="1000" cy="175" r="1150">
  <stop offset="0%" stop-color="${color}" stop-opacity="0"/>
  <stop offset="12%" stop-color="${color}" stop-opacity="${inner}"/>
  <stop offset="100%" stop-color="${color}" stop-opacity="${outer}"/>
</radialGradient></defs>
<rect x="-400" y="-600" width="2400" height="2200" fill="url(#hourlight)" pointer-events="none"/>`
}

// An ema: the small wooden prayer plaque of a shrine, hung from a red cord.
function ema(n: NonNullable<Stats['next']>): string {
  const [l1, l2] = wrap2(n.top ?? '', 15)
  const more = n.count > 1 ? `+${n.count - 1} · ` : ''
  const foot = `${more}/next${n.jira ? ` · Jira ${n.jira}` : ''}`
  return `
  <g>
    <path class="cord" stroke="#b4473a" stroke-width="2" d="M1078 96L1060 122M1078 96L1096 122"/>
    <circle class="frame" cx="1078" cy="94" r="4"/>
    <path d="M1018 140L1078 116L1138 140V248H1018Z" fill="#e7cfa4" stroke="#a88560" stroke-width="2.5"/>
    <path d="M1018 140L1078 116L1138 140" fill="none" stroke="#8a6a4a" stroke-width="5" stroke-linejoin="round"/>
    <text class="lbl" x="1078" y="164" text-anchor="middle" style="font-size:20px;fill:#b4473a">次</text>
    ${n.top ? `<text class="lbl" x="1078" y="188" text-anchor="middle" style="font-size:14px">${esc(l1)}</text>` : ''}
    ${l2 ? `<text class="lbl" x="1078" y="206" text-anchor="middle" style="font-size:14px">${esc(l2)}</text>` : ''}
    <text class="lbl" x="1078" y="234" text-anchor="middle" style="font-size:12px;fill:#6b5844">${esc(foot)}</text>
  </g>`
}

// A click on the room: the capybara squeaks and its yuzu hops, or the
// samurai bows. Drawn for a few seconds, then the room goes back to itself.
function react(svg: string, kind: 'bow' | 'squeak', working: boolean): string {
  const css = `
  @keyframes hop { 0%, 100% { transform: translateY(0px) rotate(0deg); } 30% { transform: translateY(-14px) rotate(-14deg); } 55% { transform: translateY(0px) rotate(8deg); } 75% { transform: translateY(-5px) rotate(-4deg); } }
  @keyframes bounce { 0%, 100% { transform: translateY(0px); } 30% { transform: translateY(-5px); } 60% { transform: translateY(0px); } }
  @keyframes bow { 0%, 12% { transform: scale(1, 1); } 35%, 65% { transform: scale(1.02, 0.84); } 88%, 100% { transform: scale(1, 1); } }
  @keyframes say { 0% { transform: translate(0px, 6px); opacity: 0; } 15%, 75% { opacity: 1; } 100% { transform: translate(6px, -22px); opacity: 0; } }
  .say { font-family: 'Yu Mincho', 'Hiragino Mincho ProN', 'Noto Serif JP', serif; fill: #8a4a32; font-size: 22px; animation: say 1.8s ease-out infinite; }
`
  let out = svg.replace('</style>', `${css}</style>`)
  if (kind === 'squeak') {
    out = out
      .replace('<g class="yuzubob">', '<text class="say" x="112" y="6">キュッ♪</text><g class="yuzubob" style="animation: hop 0.9s ease-in-out infinite">')
      // The head may already carry the dozing nod; the bounce replaces it.
      .replace(/<g class="head"( style="[^"]*")?/, '<g class="head" style="animation: bounce 0.9s ease-in-out infinite"')
  } else if (working) {
    out = out
      .replace('<g class="kata">', '<g class="kata" style="animation: bow 3.2s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%">')
      .replace('</style>', '  .swing { animation: none !important; transform: rotate(-8deg); } .smear-arc, .speedfx, .dust { display: none; }\n</style>')
      .replace('<!-- fireflies, seen at night -->', '<text class="say" x="300" y="560">礼</text><!-- fireflies, seen at night -->')
  } else {
    out = out
      .replace('<g class="zen">', '<g class="zen" style="animation: bow 3.2s ease-in-out infinite">')
      .replace('<!-- fireflies, seen at night -->', '<text class="say" x="300" y="640">礼</text><!-- fireflies, seen at night -->')
  }
  return out
}

export function buildScene(s: Stats, nowSec: number): string {
  const five = s.limits.find(l => l.kind === 'five_hour')
  const ramPct = s.ramUsed !== undefined && s.ramTotal ? (s.ramUsed / s.ramTotal) * 100 : undefined
  const L = labels(s)
  let svg = SCENE

  must(svg, '</style>')
  svg = svg.replace('</style>', `${STATS_CSS}</style>`)

  const bloomRe = /<g class="bloom">[\s\S]*?<\/g>\s*<g class="bloom-c">[\s\S]*?<\/g>/
  must(svg, bloomRe)
  svg = svg.replace(bloomRe, blossoms(five?.percentUsed))

  const vase = '<path class="vase"'
  must(svg, vase)
  svg = svg.replace(vase, `${fallen(five?.percentUsed)}${vase}`)

  const mat = '<!-- tatami mat under the shelf -->'
  must(svg, mat)
  svg = svg.replace(mat, `${L.plaque}${scroll(s.work)}\n  ${mat}`)

  const smokeRe = /\s*<circle class="ember emberglow"[^>]*\/>(\s*<path class="smoke wisp[^>]*\/>)+/
  must(svg, smokeRe)
  svg = svg.replace(smokeRe, `\n      ${incense(s.cpu)}`)

  // The lantern is the context window: bright on a fresh conversation, its
  // glow shrinking and its paper dimming as the context fills.
  const ctx = clamp(s.context ?? 0)
  const glow = '<circle class="glowpulse" cx="1000" cy="175" r="190" fill="url(#lampglow)"/>'
  must(svg, glow)
  const dark = s.daypart === 'night' ? 1 : s.daypart === 'evening' ? 0.5 : 0
  svg = svg.replace(glow, `<circle class="glowpulse" cx="1000" cy="175" r="${Math.round(190 - ctx * 0.8 + dark * 90)}" fill="url(#lampglow)" opacity="${Math.min(1, 1 - ctx * 0.0075 + dark * 0.3).toFixed(2)}"/>`)
  const lamp = '<ellipse class="lamp" cx="1000" cy="175" rx="46" ry="56"/>'
  must(svg, lamp)
  svg = svg.replace(lamp, `${lamp}<ellipse cx="1000" cy="175" rx="46" ry="56" fill="#8a7458" opacity="${(ctx * 0.004).toFixed(2)}"/>`)

  if (isWorking(s.work)) {
    // A busy room: the dragonfly darts three times as often.
    svg = svg.replace('</style>', '  .dfly, .lines1, .lines2 { animation-duration: 6s !important; }\n</style>')
  } else {
    // Resting: the yuzu capybara dozes, nodding, with eyes shut and drifting z's.
    const eyes = /<g class="blink"><ellipse[^>]*\/>(<circle[^>]*\/>)?<\/g>/
    must(svg, eyes)
    svg = svg.replace(eyes, '<path class="ink-s" stroke-width="2.5" d="M50 61q6 4 12 0"/>')
    svg = svg.replace('<g class="head">', '<g class="head" style="animation: nod 7s ease-in-out infinite">')
    const yuzuBob = '<g class="yuzubob">'
    must(svg, yuzuBob)
    svg = svg.replace(
      yuzuBob,
      [0, 1, 2]
        .map(i => `<text class="lbl zz" x="${108 + i * 6}" y="${22 - i * 4}" style="font-size:${14 + i * 4}px;animation-delay:-${(i * 1.6).toFixed(1)}s">z</text>`)
        .join('') + yuzuBob,
    )
    svg = svg.replace(
      '</style>',
      `  @keyframes nod { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-5deg); } }
  .zz { fill: #7a6650; opacity: 0; animation: zz 4.8s ease-out infinite; }
  @keyframes zz { 0% { transform: translate(0px, 0px); opacity: 0; } 20% { opacity: 0.8; } 100% { transform: translate(14px, -34px); opacity: 0; } }
</style>`,
    )
  }

  // Outside the round window: a pagoda on the far ridge, birds crossing now and
  // then, and a sky that runs from morning to sunset as the 5-hour limit is used.
  const used = clamp(five?.percentUsed ?? 0)
  const sky = '<rect class="sky" x="100" y="130" width="340" height="340"/>'
  const orb = '<circle class="orb" cx="340" cy="230" r="34"/>'
  const ridge = '<path class="mtn2" d="M100 400L170 330L215 360L290 290L360 350L440 310V470H100Z"/>'
  for (const a of [sky, orb, ridge]) must(svg, a)
  if (s.daypart === 'night') {
    // At night the same story with the moon: it sinks and the sky deepens
    // as the limit is used.
    svg = svg
      .replace(sky, `<rect x="100" y="130" width="340" height="340" fill="${lerpHex(NIGHT_SKY, used)}"/>${NIGHT_STARS}`)
      .replace(orb, `<circle cx="340" cy="${(215 + used * 1.4).toFixed(0)}" r="26" fill="#f3ead2"/><circle cx="350" cy="${(209 + used * 1.4).toFixed(0)}" r="22" fill="${lerpHex(NIGHT_SKY, used)}" opacity="0.9"/>`)
      .replace(ridge, `${ridge}${pagoda('#262b3c')}`)
      .replace('</style>', '  .mtn { fill: #3a4360; } .mtn2 { fill: #2d3550; } .cloud { fill: #4a5470; }\n</style>')
  } else {
    svg = svg
      .replace(sky, `<rect x="100" y="130" width="340" height="340" fill="${lerpHex(SKY, used)}"/>${BIRDS}`)
      .replace(orb, `<circle cx="340" cy="${(230 + used * 1.3).toFixed(0)}" r="34" fill="${lerpHex(SUN, used)}"/>`)
      .replace(ridge, `${ridge}${pagoda('#a88f78')}`)
  }

  // While Claude works, the samurai stands and practises sword cuts.
  if (isWorking(s.work)) {
    const zenRe = /<g class="zen">[\s\S]*?<\/g>/
    must(svg, zenRe)
    const kata = training(s.cpu)
    svg = svg.replace(zenRe, kata.markup)
    if (kata.css) svg = svg.replace('</style>', `${kata.css}</style>`)
    svg = svg
      .replace('<path class="tsuka" stroke-width="8" d="M470 866L520 860"/>', '')
      .replace(/<ellipse class="tsuba" cx="470"[^>]*\/>/, '')
      .replace('<ellipse class="aura calm"', '<ellipse class="aura" style="display:none"')
  }

  const flies = '<!-- fireflies, seen at night -->'
  must(svg, flies)
  svg = svg.replace(flies, `${L.cpu}\n  ${flies}`)

  const paper = '<rect class="paper" x="1354" y="82" width="194" height="466"/>'
  must(svg, paper)
  svg = svg.replace(paper, `${paper}${shojiCells(ramPct)}`)

  const puffRe = /(\s*<g class="puff[^"]*">[^\n]*<\/g>)+/
  must(svg, puffRe)
  svg = svg.replace(puffRe, `\n    ${steam(s.gpu)}`)

  const tier = heatTier(s.gpu?.temp)
  const soakRe = /<g class="float" clip-path="url\(#tubclip\)">[\s\S]*?(?=<path class="water")/
  must(svg, soakRe)
  svg = svg.replace(soakRe, `${soaker(tier)}\n    `)

  const ripple = '<ellipse class="water-l ripple" cx="120" cy="84" rx="40" ry="5"/>'
  must(svg, ripple)
  const rippleDur = ['', '', 'style="animation-duration:2.5s" ', 'style="animation-duration:1.5s" '][tier]
  svg = svg.replace(ripple, `<ellipse class="water-l ripple" ${rippleDur}cx="120" cy="84" rx="40" ry="5"/>${bubbles(tier)}`)

  const yuzu = '<g class="yfloat">'
  must(svg, yuzu)
  const yuzuDur = ['', '', ' style="animation-duration:4s"', ' style="animation-duration:1.6s"'][tier]
  svg = svg.replace(yuzu, `<g class="yfloat"${yuzuDur}>`)

  const capy = '<!-- capybara with a yuzu on its head'
  must(svg, capy)
  svg = svg.replace(capy, `${L.ram}${L.gpu}\n  ${capy}`)

  // The light through the shoji onto the capybaras follows the hour: cool
  // moonlight at night, low orange at sunset, soft pink at dawn.
  const beam: Partial<Record<Daypart, [string, number]>> = {
    dawn: ['#ffd6d0', 0.6],
    evening: ['#ffbf7a', 0.65],
    night: ['#c9d8f5', 0.45],
  }
  const light = beam[s.daypart ?? 'day']
  if (light) svg = svg.replace('</style>', `  .beam-top { stop-color: ${light[0]}; stop-opacity: ${light[1]}; } .beam-bot { stop-color: ${light[0]}; }\n</style>`)

  // The shoji take the same light: the paper turns with the hour, and the panes
  // lit by RAM stay a warm glow against it, like rooms lit from inside.
  const shoji: Partial<Record<Daypart, [string, string, number]>> = {
    dawn: ['#fbe6e0', '#f8cfa0', 0.6],
    evening: ['#f8dcc2', '#f5ae5c', 0.65],
    night: ['#c3cde2', '#f6c060', 0.85],
  }
  const panes = shoji[s.daypart ?? 'day']
  if (panes) svg = svg.replace('</style>', `  .paper { fill: ${panes[0]}; } .lit { fill: ${panes[1]}; opacity: ${panes[2]}; animation: none; }\n</style>`)

  // The ema board beside the shoji: the top suggested next step, and only a
  // count of Jira issues, never their titles.
  if (s.next) {
    const dragonfly = '<!-- dragonfly near the shoji -->'
    must(svg, dragonfly)
    svg = svg.replace(dragonfly, `${ema(s.next)}\n  ${dragonfly}`)
  }

  if (s.reaction) svg = react(svg, s.reaction, isWorking(s.work))

  const end = svg.lastIndexOf('</svg>')
  svg = `${svg.slice(0, end)}${daylight(s.daypart)}${ribbon(s)}\n${svg.slice(end)}`

  return keepPhase(svg, nowSec)
}
