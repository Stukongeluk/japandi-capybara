// The terminal's own small room: a pixel capybara soaking in its hinoki tub,
// drawn in half-block characters (two pixels a cell) for the band above the
// prompt. Steam follows GPU load, the bath heats with GPU temperature, and the
// capybara dozes while Claude rests.

import type { Stats } from './stats-scene.ts'
import { heatTier, isWorking } from './stats-scene.ts'

export const ART_COLUMNS = 18
export const ART_ROWS = 5 // 10 pixels tall

const PALETTE: Record<string, number> = {
  W: 0xc9a272, // hinoki
  D: 0x8a6a4a, // tub band
  A: 0x9cc5c1, // water
  B: 0xe8f4f2, // bubble
  C: 0xa5774c, // capybara
  c: 0x7a5233, // capybara shade, closed eye
  r: 0xc9704f, // flushed fur
  R: 0xe0604a, // blush
  K: 0x1a1410, // eye
  w: 0xffffff, // eye white
  Y: 0xe8b13a, // yuzu
  S: 0xe9e2d6, // steam
  T: 0xf3efe6, // towel
  d: 0x9fd2e3, // sweat drop
}
const DEFAULT = 0x01000000

// One row of the tub and water, shared by every frame.
const TUB = [
  'AAAAAAAAAAAAAAAAAA',
  'WWWWWWWWWWWWWWWWWW',
  'DDDDDDDDDDDDDDDDDD',
  'WWWWWWWWWWWWWWWWWW',
]

// The capybara's head, facing left, with its eye at column 2 of the sprite.
function head(tier: 0 | 1 | 2 | 3, awake: boolean): string[] {
  const fur = tier >= 2 ? 'r' : 'C'
  const eye = tier === 3 ? 'K' : tier === 2 ? 'K' : awake ? 'K' : 'c'
  const cheek = tier >= 1 ? 'R' : fur
  const top = tier === 3 ? '..YT..' : tier === 2 ? '...Y.T' : '..YT..'
  return [
    top,
    `.${fur}${fur}${fur}${fur}c`,
    `c${fur}${eye}${fur}${fur}${fur}`,
    `c${fur}${cheek}${fur}${fur}${fur}`,
    `.${fur}${fur}${fur}${fur}.`,
  ]
}

function grid(s: Stats, frame: number): string[] {
  const rows = Array.from({ length: ART_ROWS * 2 }, () => Array<string>(ART_COLUMNS).fill('.'))
  const put = (x: number, y: number, ch: string) => {
    if (y >= 0 && y < rows.length && x >= 0 && x < ART_COLUMNS && ch !== '.') rows[y]![x] = ch
  }
  const tier = heatTier(s.gpu?.temp)
  const awake = isWorking(s.work) || tier >= 2

  // Head: sits low in the water, or climbs out when the bath is too hot.
  // At its hottest it climbs out: raised a pixel, body showing to the
  // waterline, and a nervous sideways shiver.
  const lift = tier === 3 ? 1 : 0
  const shiver = tier === 3 ? frame % 2 : 0
  const sprite = head(tier, awake)
  sprite.forEach((line, y) => [...line].forEach((ch, x) => put(6 + shiver + x, 1 + y - lift, ch)))
  if (tier === 3) {
    for (let y = sprite.length - lift; y < 6; y++) for (let x = 7; x <= 10; x++) put(x + shiver, y, x === 7 ? 'c' : 'r')
  }
  if (tier >= 2) put(12 + shiver, 2 - lift + (frame % 2), 'd')
  if (tier === 3) put(4 + shiver, 3 - lift, 'd')

  // Water and tub; the waterline holds the head's lower edge.
  TUB.forEach((line, i) => [...line].forEach((ch, x) => { if (i > 0 || rows[6]![x] === '.') put(x, 6 + i, ch) }))

  // Bubbles in the water as it heats.
  const bubbles = [0, 2, 4, 6][tier]!
  for (let i = 0; i < bubbles; i++) put((i * 5 + frame * 3) % ART_COLUMNS, 6, (i + frame) % 2 ? 'B' : 'A')

  // Steam rising from the water: more puffs with more GPU load.
  const puffs = 1 + Math.round((Math.min(100, s.gpu?.util ?? 0) / 100) * 2)
  const columns = [2, 14, 16]
  for (let i = 0; i < puffs; i++) {
    const y = 4 - ((frame + i * 2) % 5)
    put(columns[i]!, y, 'S')
    put(columns[i]! + ((frame + i) % 2 ? 1 : -1), y - 1, 'S')
  }
  return rows.map(r => r.join(''))
}

const encode = (words: Uint32Array): string => {
  const bytes = new Uint8Array(words.buffer)
  const withBase64 = bytes as Uint8Array & { toBase64?: () => string }
  if (typeof withBase64.toBase64 === 'function') return withBase64.toBase64()
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

// Packs pairs of pixel rows into half-block cells: [codePoint, fg, bg] each.
export function artCells(s: Stats, frame: number): string {
  return pack(grid(s, frame), ART_COLUMNS, ART_ROWS, PALETTE)
}

// For checking the art in a plain terminal: the pixels as text.
export function artPreview(s: Stats, frame: number): string {
  return grid(s, frame).join('\n')
}

// The samurai at the band's right end: a row of straw practice posts, one per
// task-list step. Finished steps are cut stumps, waiting steps stand in line,
// and he cuts the post of the current step, faster as the CPU works harder.
// While Claude rests he meditates beside a stick of incense.

export const SAMURAI_COLUMNS = 22
export const SAMURAI_ROWS = 5 // 10 pixels tall

const SAMURAI_PALETTE: Record<string, number> = {
  K: 0x1a1410, // hair
  s: 0xe7c39a, // skin
  G: 0xe8e0cf, // gi
  N: 0x3a4a6b, // hakama
  L: 0xd8dee6, // blade
  h: 0x4a2e1f, // hilt
  m: 0xf6f1e6, // smear of the cut
  M: 0xcdb06a, // straw
  D: 0x8a6a4a, // rope band
  P: 0x7a5233, // post
  F: 0xb9a86a, // tatami
  i: 0x6b4f33, // incense stick
  e: 0xe0604a, // ember
  S: 0xe9e2d6, // smoke, speed lines
  d: 0x9fd2e3, // sweat
  w: 0xffffff, // the hit
}

// Twelve pixels wide, drawn from x = 10; the blade reaches the current post.
const POSES: Record<string, string[]> = {
  raise: [
    '..........L.',
    '......KK.L..',
    '......Ks.h..',
    '.....GGGGh..',
    '......GGG...',
    '......GGG...',
    '.....NNNN...',
    '.....NN.NN..',
    '.....N...N..',
  ],
  over: [
    '..LL........',
    '....LhKK....',
    '.....hKs....',
    '.....GGGG...',
    '......GGG...',
    '......GGG...',
    '.....NNNN...',
    '....NN..NN..',
    '....N....N..',
  ],
  cut: [
    '..m.........',
    '.m....KK....',
    'm.....Ks....',
    '..hhGGGGG...',
    '.L....GGG...',
    'L.....GGG...',
    '.....NNNN...',
    '...NNN..NN..',
    '...N.....N..',
  ],
  sit: [
    '............',
    '............',
    '............',
    '......KK....',
    '......Ks....',
    '.....GGGG...',
    '....GGGGGG..',
    '....GsNNsG..',
    '...NNNNNNNN.',
  ],
}

// Which poses he steps through, a frame each, by CPU tier.
const DRILLS = [
  ['raise', 'raise', 'over', 'cut', 'cut', 'cut'],
  ['raise', 'over', 'cut', 'cut'],
  ['raise', 'cut'],
]

function samuraiGrid(s: Stats, frame: number): string[] {
  const W = SAMURAI_COLUMNS
  const rows = Array.from({ length: SAMURAI_ROWS * 2 }, () => Array<string>(W).fill('.'))
  const put = (x: number, y: number, ch: string) => {
    if (y >= 0 && y < rows.length && x >= 0 && x < W && ch !== '.') rows[y]![x] = ch
  }
  for (let x = 0; x < W; x++) put(x, 9, 'F')

  const plan = s.work?.plan ?? []
  const working = isWorking(s.work)
  const done = plan.filter(p => p.status === 'completed').length
  const current = plan.some(p => p.status === 'in_progress') || (working && plan.length === 0)
  const waiting = plan.filter(p => p.status === 'pending').length

  // The posts, two pixels wide at x = 9, 6, 3, 0: the current step nearest him,
  // then the waiting ones, then stumps for finished ones in what room is left.
  const post = (x: number, hit: boolean) => {
    for (let y = 3; y <= 7; y++) for (const dx of [0, 1]) put(x + dx, y, y === 4 || y === 6 ? 'D' : 'M')
    put(x, 8, 'P')
    put(x + 1, 8, 'P')
    if (hit) {
      put(x + 1, 4, 'w')
      put(x + 1, 5, 'w')
      put(x - 1 - (frame % 2), 2, 'M')
    }
  }
  const stump = (x: number) => {
    put(x, 7, 'M')
    put(x + 1, 6, 'M')
    put(x + 1, 7, 'M')
    put(x, 8, 'P')
    put(x + 1, 8, 'P')
  }
  const slots = [9, 6, 3, 0]
  let slot = 0
  const tier = !working ? -1 : (s.cpu ?? 0) >= 80 ? 2 : (s.cpu ?? 0) >= 55 ? 1 : 0
  const drill = tier >= 0 ? DRILLS[tier]! : []
  const pose = tier >= 0 ? drill[frame % drill.length]! : 'sit'
  if (current) post(slots[slot++]!, pose === 'cut' && (frame % drill.length) === drill.indexOf('cut'))
  else if (!working) slot++ // the incense takes the first place
  for (let i = 0; i < waiting && slot < slots.length; i++) post(slots[slot++]!, false)
  for (let i = 0; i < done && slot < slots.length; i++) stump(slots[slot++]!)

  POSES[pose]!.forEach((line, y) => [...line].forEach((ch, x) => put(10 + x, y, ch)))

  if (pose === 'sit') {
    // The sword laid before him and a stick of incense, its smoke drifting.
    if (current || waiting) for (let x = 13; x <= 16; x++) put(x, 9, x === 16 ? 'h' : 'L')
    else {
      put(10, 8, 'i')
      put(10, 7, 'e')
      const y = 6 - (frame % 4)
      put(10 + ((frame >> 1) % 2), y, 'S')
      put(11 - ((frame >> 1) % 2), y - 2, 'S')
    }
  } else {
    // Sweat as he works harder, speed lines when the CPU runs flat out.
    if (tier >= 1) put(19, 1 + (frame % 3), 'd')
    if (tier === 2) for (const y of [3, 5]) put(20 + (frame % 2), y, 'S')
  }
  return rows.map(r => r.join(''))
}

function pack(px: string[], columns: number, rowCount: number, palette: Record<string, number>): string {
  const words = new Uint32Array(columns * rowCount * 3)
  for (let row = 0; row < rowCount; row++) {
    for (let x = 0; x < columns; x++) {
      const top = palette[px[row * 2]![x]!]
      const bottom = palette[px[row * 2 + 1]![x]!]
      const i = (row * columns + x) * 3
      if (top !== undefined && bottom !== undefined) words.set([0x2580, top, bottom], i)
      else if (top !== undefined) words.set([0x2580, top, DEFAULT], i)
      else if (bottom !== undefined) words.set([0x2584, bottom, DEFAULT], i)
      else words.set([0x20, DEFAULT, DEFAULT], i)
    }
  }
  return encode(words)
}

export function samuraiCells(s: Stats, frame: number): string {
  return pack(samuraiGrid(s, frame), SAMURAI_COLUMNS, SAMURAI_ROWS, SAMURAI_PALETTE)
}

export function samuraiPreview(s: Stats, frame: number): string {
  return samuraiGrid(s, frame).join('\n')
}

const pct = (n: number) => `${Math.round(n)}%`
const pad2 = (n: number) => String(n).padStart(2, '0')

// The terminal band: a warm frame whose colour follows the hour, a title row,
// what Claude is doing, two rows of readings with small meters, and the next
// suggestion (or the quiet extras).
export type Tone = { frame: string; accent: string; sky: string; icon: string; label: string }
export const TONES: Record<string, Tone> = {
  dawn: { frame: '#d99a9a', accent: '#b4473a', sky: '#e8a0a0', icon: '✦', label: 'dawn' },
  day: { frame: '#c9a272', accent: '#8a4a32', sky: '#e8b13a', icon: '☀', label: 'day' },
  evening: { frame: '#d98a4a', accent: '#b4473a', sky: '#ef9a5a', icon: '◐', label: 'evening' },
  night: { frame: '#6a78a8', accent: '#c9a0d0', sky: '#c3cde2', icon: '☾', label: 'night' },
}
export const meter = (p: number) => {
  const n = Math.max(0, Math.min(5, Math.round(p / 20)))
  return '▰'.repeat(n) + '▱'.repeat(5 - n)
}
export type Seg = { mark: string; label: string; tail?: string; color: string }

export function bandParts(s: Stats) {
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
