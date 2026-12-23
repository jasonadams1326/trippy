import { expect, test } from 'claude-code/testing'

import { bandWords, gustOf, joined, proseWords, rainbow, roomFor, rowsOf, settle, skyWords, wrapFor } from '../hooks/paint'
import type { Room } from '../hooks/paint'
import { endOf, isFull, labelOf, levelOf, topOf } from '../hooks/curve'
import { partsOf, plainOf, wrap } from '../hooks/words'

const MIN = 60_000
const start = (power: number, from = 0) => ({ power, from, startedAt: 0 })

test('the strength curve: visible in 5 s, full at 3 min, held 4, over at 10', () => {
  for (const power of [1, 2, 3, 4]) {
    const show = start(power)
    expect(levelOf(show, 5000) >= 0.2).toBe(true)
    expect(Math.abs(levelOf(show, 3 * MIN) - topOf(power)) < 0.001).toBe(true)
    expect(levelOf(show, 7 * MIN - 1)).toBe(topOf(power))
    expect(levelOf(show, 8.5 * MIN) < topOf(power)).toBe(true)
    expect(levelOf(show, 10 * MIN)).toBe(0)
    expect(endOf(show)).toBe(10 * MIN)
  }
  expect(labelOf(start(3), 3 * MIN + 40_000)).toBe('level 3 · 6:20 left')
})

test('5 starts at full strength; 4 is not', () => {
  expect(isFull(start(4))).toBe(false)
  expect(isFull(start(5))).toBe(true)
  expect(levelOf(start(5), 2000)).toBe(1)
})

test('a lower level replaces a higher one within seconds', () => {
  expect(levelOf(start(1, 1), 0)).toBe(1)
  expect(levelOf(start(1, 1), 4000)).toBe(topOf(1))
  expect(levelOf(start(3, 1), 4 * MIN)).toBe(topOf(3))
})

test('every level is wilder on the chat than the one below', () => {
  expect(roomFor(1)).toBe(null)
  const travel = [2, 3, 4, 5].map(power => {
    const [level, room] = [topOf(power), roomOf(power)] as const
    let sum = 0

    for (let t = 0; t < 120; t += 1) {
      for (const g of settle(PAGE, 120, room, { t, level })) {
        sum += Math.abs(g.y - g.line * room.leading - room.up) + g.drip
      }
    }

    return sum
  })
  expect(travel[0]).toBe(0)
  expect(travel.every((v, i) => i === 0 || v > 1.4 * (travel[i - 1] ?? 0))).toBe(true)
  expect([1, 2, 3, 4, 5].map(power => (['colour', 'breath', 'wave', 'echo', 'melt'] as const).filter(e => joined(e, topOf(power)) > 0).length)).toEqual([0, 2, 4, 5, 5])
})

test('the level never jumps, also when the level is changed', () => {
  for (const show of [start(1), start(4), start(5), start(3, 0.5), start(5, 0.8), start(1, 1), start(3, 1)]) {
    let last = show.from

    for (let ms = 0; ms <= endOf(show) + 1000; ms += 125) {
      const level = levelOf(show, ms)
      expect(Math.abs(level - last) < 0.1).toBe(true)
      last = level
    }
  }
})

const light = (word: number, ink: number): number => {
  if (word === 32) {
    return 0
  }
  let dots = 4

  if (word >= 0x2800 && word < 0x2900) {
    dots = 0

    for (let bits = word - 0x2800; bits > 0; bits >>= 1) {
      dots += bits & 1
    }
  }
  const part = (shift: number): number => (((ink >> shift) & 255) / 255) ** 2.2

  return (dots / 8) * (0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0))
}

// A flash is a pair of opposite swings of a tenth of full brightness or more.
const flashes = (frames: number[]): number => {
  let turns = 0
  let way = 0
  let low = frames[0] ?? 0
  let high = low

  for (const v of frames) {
    low = Math.min(low, v)
    high = Math.max(high, v)

    if (way >= 0 && high - v >= 0.1) {
      turns += 1
      way = -1
      low = v
      high = v
    } else if (way <= 0 && v - low >= 0.1) {
      turns += 1
      way = 1
      low = v
      high = v
    }
  }

  return turns / 2
}

const roomOf = (power: number): Room => roomFor(power) ?? { up: 0, down: 0, leading: 1, drip: 0 }
const ROOM = roomOf(5)
const PAGE = Array.from({ length: 30 }, (_, i) => 'the quick brown fox jumps over a lazy dog and naps '.repeat(2).slice(0, 92 - (i % 5) * 9))

const seconds = 6
const draw = {
  sky: { fps: 4, cells: 100 * 30, at: (t: number) => skyWords(100, 30, { t, level: 1, isLight: false }) },
  prose: { fps: 8, cells: 120 * rowsOf(30, ROOM), at: (t: number) => proseWords(PAGE, 120, ROOM, { t, level: 1, isLight: false }) },
  band: { fps: 8, cells: 100 * 5, at: (t: number) => bandWords(100, 5, { t, level: 1, isLight: false }, 'x') },
}

for (const [name, { fps, cells, at }] of Object.entries(draw)) {
  // Moments apart enough to meet the tides coming in, full, going out and gone.
  for (const from of [5000, 5008, 5016, 5024, 5032]) {
    test(`nothing flashes at full strength: ${name} at ${from} s`, () => {
      const history: number[][] = Array.from({ length: cells }, () => [])
      const totals: number[] = []

      for (let f = 0; f < fps * seconds; f += 1) {
        const words = at(from + f / fps)
        let sum = 0

        for (let c = 0; c < cells; c += 1) {
          const v = light(words[c * 3] ?? 32, words[c * 3 + 1] ?? 0)
          history[c]?.push(v)
          sum += v
        }
        totals.push(sum / cells)
      }
      const worst = Math.max(...history.map(flashes)) / seconds
      const jump = Math.max(...totals.slice(1).map((v, i) => Math.abs(v - (totals[i] ?? v))))
      expect(worst < 3).toBe(true)
      expect(flashes(totals)).toBe(0)
      expect(jump).toBeLessThan(0.02)
    })
  }
}

test('the window is drawn in signs no code uses, one cell wide', () => {
  const words = skyWords(120, 40, { t: 9000, level: 1, isLight: false })

  for (let i = 0; i < words.length; i += 3) {
    const word = words[i] ?? 0
    expect(word === 32 || word > 126).toBe(true)
  }
})

test('the status line keeps its characters and its links', () => {
  const link = '\x1b]8;;https://a.b\x07main\x1b]8;;\x07'
  const out = rainbow(`\x1b[31mwork\x1b[0m ${link} 42%`, { t: 1, level: 1, isLight: false })
  // eslint-disable-next-line no-control-regex
  const plain = out.replace(/\x1b\[[0-9;]*m/g, '')
  expect(plain).toBe(`work ${link} 42%`)
})
test('when off, it draws nothing and starts no timer', async ($, on) => {
  let timers = 0
  on('command.register', () => ({ value: { command: 'trippy' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.every', () => {
    timers += 1

    return { deny: 'none' }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({
    plugin: 'trippy',
    surface: 'terminal',
    component: 'Underlay',
    props: { columns: 80, rows: 24, isWorking: false, view: {} },
  })
  expect(await ui.find({ type: 'Raster' })).toBe(undefined)
  expect(timers).toBe(0)
  await ui.unmount()
})

for (const power of [2, 3, 4, 5]) {
  test(`the chat bends but loses nothing at level ${power}: no letter hidden, words unbroken, all inside`, () => {
    expect(PAGE.every(line => line.length <= wrapFor(120))).toBe(true)
    const letters = PAGE.join('').replace(/ /g, '').length
    const room = roomOf(power)
    const rows = rowsOf(PAGE.length, room)
    let moved = 0

    for (const level of [0.05, 0.3, 0.6, 1]) {
      for (let t = 0; t < 60; t += 0.5) {
        const glyphs = settle(PAGE, 120, room, { t, level })
        expect(glyphs.length).toBe(letters)
        expect(new Set(glyphs.map(g => g.y * 120 + g.x)).size).toBe(letters)
        expect(glyphs.every(g => g.x >= 0 && g.x < 120 && g.y >= 0 && g.y < rows)).toBe(true)
        expect(glyphs.every((g, k) => {
          const last = glyphs[k - 1]

          return last?.line !== g.line || (g.i === last.i + 1 ? g.x === last.x + 1 : g.x > last.x + 1)
        })).toBe(true)
        moved = Math.max(moved, ...glyphs.map(g => Math.abs(g.y - g.line * room.leading - room.up)))
      }
    }
    expect(moved >= room.up).toBe(true)
  })
}

test('each effect ebbs: now all lines, now a few, now none, and never for long', () => {
  for (const effect of ['wave', 'breath', 'melt', 'colour', 'echo'] as const) {
    const seen = { all: 0, few: 0, none: 0 }
    const steps = 4 * 600

    for (let f = 0; f < steps; f += 1) {
      const moved = PAGE.filter((_, y) => gustOf(effect, y, f / 4) > 0.25).length
      seen[moved === 0 ? 'none' : moved > 24 ? 'all' : 'few'] += 1 / steps
    }
    expect(seen.all > 0.12 && seen.all < 0.5).toBe(true)
    expect(seen.few > 0.25).toBe(true)
    expect(seen.none > 0.1).toBe(true)
  }
})

test('prose waves; code, tables, links and wide characters stay still', () => {
  const text = 'Hi **there**\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nПривет, мир\n\n| a | b |\n| --- | --- |\n\nsee [x](https://a.b)\n\n日本'
  expect(partsOf(text, 60)).toEqual([
    { kind: 'wave', lines: ['Hi there'] },
    { kind: 'still', text: '```ts\nconst a = 1\n\nconst b = 2\n```' },
    { kind: 'wave', lines: ['Привет, мир'] },
    { kind: 'still', text: '| a | b |\n| --- | --- |\n\nsee [x](https://a.b)\n\n日本' },
  ])
  expect(plainOf('## A `**b**` *c* snake_case 2 * 3 * 4')).toBe('A **b** c snake_case 2 * 3 * 4')
})

test('wrapping loses no words and keeps a list indented', () => {
  const line = `- ${'word '.repeat(30)}${'x'.repeat(90)}`
  const rows = wrap(line, 40)
  expect(rows.every(row => row.length <= 40)).toBe(true)
  expect(rows.slice(1).every(row => row.startsWith('  '))).toBe(true)
  expect(rows.join('').replace(/ /g, '')).toBe(line.replace(/ /g, ''))
})
