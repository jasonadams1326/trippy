import { smooth } from './curve'

// Every picture is a pure function of the time `t` (seconds) and the level (0
// to 1), packed as a Raster's cells: [code point, foreground, background].
const NONE = 0x01000000
const SPACE = 32
const TAU = Math.PI * 2
export const BREATH = 7
const HUES = 32
const SHADES = 8

const cp = (s: string): number => s.codePointAt(0) ?? SPACE
const DOT = cp('·')
const BEAD = cp('•')
const SHUT = cp('○')
const OPEN = cp('◉')
const HEAD = cp('●')
const STRING = cp('│')
const VOID = 0x2800
// The dots of a braille character: BRAILLE[column][row], two by four.
const BRAILLE = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]]

const hsv = (h: number, s: number, v: number): number => {
  const part = (n: number): number => {
    const k = (n + h * 6) % 6

    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
  }

  return (part(5) << 16) | (part(3) << 8) | part(1)
}

// Shade 0 is nearly the terminal's own background, so a glyph fades in and out.
const paletteOf = (isLight: boolean): Uint32Array => {
  const colors = new Uint32Array(HUES * SHADES)

  for (let h = 0; h < HUES; h += 1) {
    for (let s = 0; s < SHADES; s += 1) {
      const a = (s + 1) / SHADES
      colors[h * SHADES + s] = isLight
        ? hsv(h / HUES, 0.08 + 0.72 * a, 1 - 0.38 * a)
        : hsv(h / HUES, 0.68, 0.1 + 0.8 * a)
    }
  }

  return colors
}
const DARK = paletteOf(false)
const LIGHT = paletteOf(true)

/** `hue` in turns, `shade` 0 to 1. */
export const inkOf = (hue: number, shade: number, isLight: boolean): number => {
  const h = Math.floor((hue - Math.floor(hue)) * HUES) % HUES
  const s = Math.min(SHADES - 1, Math.max(0, Math.floor(shade * SHADES)))

  return (isLight ? LIGHT : DARK)[h * SHADES + s] ?? 0
}

const pack = (words: Uint32Array): string =>
  (new Uint8Array(words.buffer) as Uint8Array & { toBase64: () => string }).toBase64()

const blank = (cells: number): Uint32Array => {
  const words = new Uint32Array(cells * 3)

  for (let i = 0; i < words.length; i += 3) {
    words[i] = SPACE
    words[i + 1] = NONE
    words[i + 2] = NONE
  }

  return words
}

export type Look = { t: number; level: number; isLight: boolean }

const breathAt = (t: number): number => Math.sin((TAU * t) / BREATH)

// Each effect comes and goes on a tide of its own, so they rarely crest together.
const TIDES = { wave: 0, colour: 19, melt: 43, comet: 71, sky: 97, breath: 112, echo: 133 }
type Effect = keyof typeof TIDES

/** How far an effect's tide is in, -1 (out) to 1. It turns every half minute or so. */
const tideOf = (effect: Effect, t: number): number => {
  const s = t + TIDES[effect]

  return 0.62 * Math.sin((TAU * s) / 29) + 0.38 * Math.sin((TAU * s) / 47 + TIDES[effect])
}

/**
 * How much of an effect one line of the chat gets, 0 to 1. With the tide in it
 * is every line, half way a few lines that drift along, and with it out none.
 * A lower level reaches fewer lines, for less of the time.
 */
export const gustOf = (effect: Effect, line: number, t: number, level = 1): number => {
  const place = 0.6 * Math.sin(line * 0.42 - t * 0.19 + TIDES[effect]) + 0.4 * Math.sin(line * 0.17 + t * 0.13)

  return smooth(0.42 - 0.35 * (1 - level) + 1.5 * tideOf(effect, t) + 0.75 * place)
}

// The eyes sit on a brick lattice, in units of one row (a column is half one).
const TILE_X = 17
const TILE_Y = 12

/**
 * The whole window: peacock eyes, warped by slow waves, with comets over them.
 * The rings are braille dots, which no code or prose near them is mistaken for.
 */
export const skyWords = (columns: number, rows: number, { t, level, isLight }: Look): Uint32Array => {
  const words = blank(columns * rows)

  if (level <= 0) {
    return words
  }
  const melt = 0.4 + 3 * level
  const swell = 1 + (0.06 + 0.14 * level) * breathAt(t)
  const width = 0.13 + 0.17 * level
  const ebb = 0.5 - 0.5 * tideOf('sky', t)
  const reach = 0.5 - 1.45 * level + 0.7 * level * ebb
  const bright = (0.42 + 0.53 * level) * (1 + 0.14 * breathAt(t)) * smooth(level / 0.14)

  // Waves that depend on one axis are worked out once a frame, not once a cell.
  const wide = columns + 1
  const warpY = new Float64Array(wide)
  const maskX = new Float64Array(wide)
  const ease = new Float64Array(wide)

  for (let x = 0; x < wide; x += 1) {
    warpY[x] = melt * 0.6 * Math.sin(x * 0.085 - t * 0.31)
    maskX[x] = Math.sin(x * 0.043 + t * 0.13)
    // Text starts at the left, so the pattern is calmer there.
    ease[x] = 0.45 + 0.55 * smooth(x / 46)
  }
  const diagonal = new Float64Array(wide + 2 * rows + 2)

  for (let d = 0; d < diagonal.length; d += 1) {
    diagonal[d] = Math.sin(d * 0.055 - t * 0.21)
  }

  // Where each cell stands in its eye: the rings are the whole numbers of `turn`.
  const turns = new Float64Array(wide * (rows + 1))
  const radii = new Float64Array(wide * (rows + 1))

  for (let y = 0; y <= rows; y += 1) {
    const warpX = melt * Math.sin(y * 0.24 + t * 0.34)

    for (let x = 0; x < wide; x += 1) {
      const px = x / 2 + warpX + melt * 0.7 * (diagonal[x + 2 * y] ?? 0) + t * 0.35
      const py = y + (warpY[x] ?? 0) - t * 0.16
      const row = Math.round(py / TILE_Y)
      const shift = row % 2 === 0 ? 0 : TILE_X / 2
      const column = Math.round((px - shift) / TILE_X)
      const dx = px - shift - column * TILE_X
      const dy = py - row * TILE_Y
      const r = Math.sqrt(dx * dx + dy * dy) * swell
      radii[y * wide + x] = r
      turns[y * wide + x] = r * 0.36 - t * 0.1 + (row * 5 + column * 3) * 0.17
    }
  }

  for (let y = 0; y < rows; y += 1) {
    const maskY = Math.sin(y * 0.13 - t * 0.17)
    // The prompt and its footer live on the last rows.
    const calm = rows - y <= 6 ? 0.6 : 1

    for (let x = 0; x < columns; x += 1) {
      const d = diagonal[x + 2 * y] ?? 0
      const mask = smooth((((maskX[x] ?? 0) + maskY + d) / 3 - reach) * 2.2)

      if (mask <= 0.03) {
        continue
      }
      const i = y * wide + x
      const r = radii[i] ?? 0
      const turn = turns[i] ?? 0
      const isCore = r < 0.95
      let char = isCore ? (breathAt(t + turn) > 0 ? OPEN : SHUT) : 0x2800

      if (!isCore) {
        // The dots inside a cell follow the slope to its neighbours, unless
        // the neighbour is in another eye.
        const across = (turns[i + 1] ?? turn) - turn
        const down = (turns[i + wide] ?? turn) - turn
        const stepX = Math.abs(across) < 0.45 ? across / 2 : 0
        const stepY = Math.abs(down) < 0.7 ? down / 4 : 0

        for (let k = 0; k < 8; k += 1) {
          const at = turn + (k >> 2) * stepX + (k & 3) * stepY

          if (at - Math.floor(at) < width) {
            char |= BRAILLE[k >> 2]?.[k & 3] ?? 0
          }
        }
      }

      if (char === 0x2800) {
        continue
      }
      const at = (y * columns + x) * 3
      words[at] = char
      words[at + 1] = inkOf(
        r * 0.055 + t * 0.018 + d * 0.12 + (isCore ? 0.4 : 0),
        // Each cell steps to its next shade at its own moment, so a breath
        // swells smoothly and the whole picture never steps at once.
        mask * bright * (ease[x] ?? 1) * calm + (((x * 7 + y * 11) % 16) / 16 - 0.5) / SHADES,
        isLight,
      )
    }
  }
  comets(words, columns, rows, { t, level, isLight })

  return words
}

const TRAIL = 12

const comets = (words: Uint32Array, columns: number, rows: number, { t, level, isLight }: Look): void => {
  const count = 1 + Math.round(level * 4)

  for (let c = 0; c < count; c += 1) {
    const fade = smooth(level * 4.5 - c + 0.6) * gustOf('comet', c * 7, t)

    if (fade < 0.05) {
      continue
    }

    // The oldest echo first, so the head lands on top.
    for (let n = TRAIL; n >= 0; n -= 1) {
      const s = t - n * 0.22 + c * 41
      const x = Math.round((0.5 + 0.48 * Math.sin(s * 0.17 + c)) * (columns - 1))
      const y = Math.round((0.46 + 0.4 * Math.sin(s * 0.23 + c * 2.1)) * (rows - 1))
      const at = (y * columns + x) * 3
      const age = n / (TRAIL + 1)
      words[at] = n === 0 ? HEAD : n < 5 ? BEAD : DOT
      words[at + 1] = inkOf(c * 0.21 + t * 0.03 - n * 0.035, (1 - age) * (0.45 + 0.5 * level) * fade, isLight)
    }
  }
}

export const sky = (columns: number, rows: number, look: Look): string => pack(skyWords(columns, rows, look))

/** Rolling lines in braille dots: flat at zero, wavier with the level. */
const waves = (words: Uint32Array, columns: number, rows: number, { t, level, isLight }: Look): void => {
  const dots = rows * 4
  const middle = (dots - 1) / 2
  const reach = middle * Math.min(1, 0.25 + level) * (0.82 + 0.18 * breathAt(t))
  const lines = level > 0.5 ? 3 : 2

  // Each line after the first is the first one's echo, a little later and dimmer.
  for (let line = lines - 1; line >= 0; line -= 1) {
    const s = t - line * 1.1

    for (let x = 0; x < columns * 2; x += 1) {
      const y = Math.round(
        middle + reach * (0.62 * Math.sin(x * 0.062 - s * 0.8) + 0.38 * Math.sin(x * 0.027 + s * 0.53)),
      )
      const at = (Math.floor(y / 4) * columns + (x >> 1)) * 3
      const bit = BRAILLE[x & 1]?.[y & 3] ?? 0
      const held = words[at] ?? SPACE
      words[at] = held >= 0x2800 ? held | bit : 0x2800 | bit
      words[at + 1] = inkOf(
        x * 0.0045 - t * 0.03 + line * 0.16,
        (0.4 + 0.55 * level) * (1 - line * 0.28) * smooth(level / 0.14),
        isLight,
      )
    }
  }
}

const EYES = ['·', 'o', '(o)', '(O)', '((O))']
const EYE_GAP = 9

const eyes = (words: Uint32Array, columns: number, y: number, { t, level, isLight }: Look): void => {
  const slide = t * 0.6
  const first = Math.floor(-slide / EYE_GAP) - 1

  for (let i = first; i * EYE_GAP + slide < columns + EYE_GAP; i += 1) {
    const open = 0.5 + 0.5 * Math.sin((TAU * t) / BREATH - i * 0.8)
    const eye = EYES[Math.min(4, Math.floor(open * (2.2 + 3 * level)))] ?? 'o'
    const from = Math.round(i * EYE_GAP + slide) - (eye.length >> 1)

    for (let k = 0; k < eye.length; k += 1) {
      const x = from + k

      if (x >= 0 && x < columns) {
        const at = (y * columns + x) * 3
        words[at] = cp(eye[k] ?? ' ')
        words[at + 1] = inkOf(
          i * 0.09 + t * 0.03 + Math.abs(k - (eye.length >> 1)) * 0.14,
          (0.45 + 0.35 * level + 0.2 * open) * smooth(level / 0.14),
          isLight,
        )
      }
    }
  }
}

/** The band above the prompt: waves, a row of eyes, and the label at its right. */
export const bandWords = (columns: number, rows: number, look: Look, label: string): Uint32Array => {
  const words = blank(columns * rows)
  const room = Math.max(0, columns - label.length - 2)

  if (look.level > 0) {
    if (rows > 1) {
      waves(words, columns, rows - 1, look)
    }
    eyes(words, columns, rows - 1, look)
  }
  const y = (rows - 1) * columns

  for (let x = room; x < columns; x += 1) {
    const char = label[x - room - 1]
    words[(y + x) * 3] = char === undefined ? SPACE : cp(char)
    words[(y + x) * 3 + 1] = look.isLight ? 0x555555 : 0xb8b8b8
  }

  return words
}
export const band = (columns: number, rows: number, look: Look, label: string): string =>
  pack(bandWords(columns, rows, look, label))

/** A comet swimming to and fro beside the spinner, with its echoes. */
export const tail = (columns: number, { t, level, isLight }: Look): string => {
  const words = blank(columns)

  for (let n = 7; n >= 0; n -= 1) {
    const x = Math.round((0.5 + 0.5 * Math.sin((t - n * 0.16) * 1.1)) * (columns - 1))
    words[x * 3] = n === 0 ? HEAD : n < 3 ? BEAD : DOT
    words[x * 3 + 1] = inkOf(t * 0.05 - n * 0.05, (1 - n / 9) * (0.4 + 0.6 * level) * smooth(level / 0.14), isLight)
  }

  return pack(words)
}

/** The same characters with a rainbow drifting through them; links are kept. */
export const rainbow = (text: string, { t, level, isLight }: Look): string => {
  const base = isLight ? 0x66 : 0x99
  const amount = Math.min(1, level * 1.5)
  let x = 0

  return `${text.replace(
    // eslint-disable-next-line no-control-regex
    /\x1b\[[0-9;:]*m|(\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))|([^\x1b\s])/gu,
    (_, link: string | undefined, char: string | undefined) => {
      if (char === undefined) {
        return link ?? ''
      }
      x += 1
      const ink = inkOf(x * 0.022 - t * 0.05, 0.85, isLight)
      const part = (shift: number): number => Math.round(base + (((ink >> shift) & 255) - base) * amount)

      return `\x1b[38;2;${part(16)};${part(8)};${part(0)}m${char}`
    },
  )}\x1b[0m`
}

/**
 * The rows a part of the chat gets to move in: above and below its lines, from
 * one line to the next (a wave would run closer ones together), and for wax.
 */
export type Room = { up: number; down: number; leading: number; drip: number }
const ROOMS: Room[] = [
  { up: 0, down: 0, leading: 1, drip: 0 },
  { up: 1, down: 1, leading: 2, drip: 0 },
  { up: 2, down: 5, leading: 2, drip: 4 },
  { up: 3, down: 7, leading: 2, drip: 5 },
]
/** None at level 1, which leaves the chat as it is. */
export const roomFor = (power: number): Room | null => ROOMS[power - 2] ?? null

// The level at which each effect joins in on the chat. From there it grows to
// its full strength at level 1, so every step up is a wilder one.
const JOINS = { colour: 0.2, breath: 0.25, wave: 0.42, echo: 0.5, melt: 0.68 }
export const joined = (effect: keyof typeof JOINS, level: number): number =>
  Math.min(1, Math.max(0, (level - JOINS[effect]) / (1 - JOINS[effect])))

/** The most lines a part may have, so that its picture stays within a Raster's 256 rows. */
export const MOST_LINES = 120
export const rowsOf = (lines: number, room: Room): number => (lines - 1) * room.leading + 1 + room.up + room.down

const SWELL = 0.22
const CREST = 3 // rows a wave rises at its strongest

/** How wide to wrap the chat's lines, so that a full breath still fits. */
export const wrapFor = (columns: number): number => Math.floor((columns - 1) / (1 + SWELL))

export type Glyph = { x: number; y: number; line: number; i: number; char: number; drip: number }

/**
 * Where every letter of the lines stands now. A line's words spread from the
 * middle and close again (a breath), each column of letters rides a curve that
 * travels along the lines (the wave), and some columns run (the melt): their
 * letters sag, and `drip` rows of wax hang from them. A letter that would land on the one
 * above it is pushed below it, so none is ever lost.
 */
export const settle = (
  lines: readonly string[],
  columns: number,
  room: Room,
  { t, level }: Pick<Look, 't' | 'level'>,
  first = 0,
): Glyph[] => {
  const glyphs: Glyph[] = []
  const wide = wrapFor(columns)
  const middle = wide / 2
  const left = Math.floor((columns - 1 - wide) / 2) * Math.min(1, level * 3)
  const taken = new Int16Array(columns).fill(-1)
  // How far each column has sunk, 0 to 1: a few streams run, the rest hold.
  const sink = Float64Array.from({ length: columns }, (_, x) => {
    const n = 0.5 + 0.28 * Math.sin(x * 0.61 + t * 0.11) + 0.22 * Math.sin(x * 0.23 - t * 0.17 + first)

    return smooth((n - 0.52) / 0.42)
  })

  for (const [y, line] of lines.entries()) {
    const breath = 0.5 + 0.5 * Math.sin((TAU * t) / BREATH - y * 0.22)
    const swell = 1 + SWELL * joined('breath', level) * breath * gustOf('breath', first + y, t, level)
    const wave = Math.min(room.up, CREST * joined('wave', level)) * gustOf('wave', first + y, t, level)
    // The lower a line hangs, the further it can run.
    const melt = room.drip * joined('melt', level) * gustOf('melt', first + y, t, level) * (0.6 + (0.4 * (y + 1)) / lines.length)

    for (const word of line.matchAll(/\S+/g)) {
      const start = Math.max(0, Math.round(left + middle + (word.index - middle) * swell))

      for (let k = 0; k < word[0].length; k += 1) {
        const x = start + k

        if (x >= columns) {
          break
        }
        const ride = Math.round(
          wave * (0.68 * Math.sin(x * 0.105 - t * 1.25 + y * 0.1) + 0.32 * Math.sin(x * 0.043 + t * 0.6)),
        )
        const run = melt * (sink[x] ?? 0)
        const sag = run > 0.9 ? 1 : 0
        const row = Math.max(room.up + y * room.leading + ride + sag, (taken[x] ?? -1) + 1)
        taken[x] = row
        glyphs.push({ x, y: row, line: y, i: word.index + k, char: word[0].charCodeAt(k), drip: Math.round(run) })
      }
    }
  }

  return glyphs
}

/**
 * Lines of the chat, waving, breathing and melting, with colour running through
 * them and echoes behind. Each effect comes and goes on its own, over all
 * the lines or a few. `first` is the first line's place in the tides, so that
 * two messages do not move alike.
 */
export const proseWords = (
  lines: readonly string[],
  columns: number,
  room: Room,
  look: Look,
  first = 0,
): Uint32Array => {
  const { t, level, isLight } = look
  const rows = rowsOf(lines.length, room)
  const words = blank(columns * rows)
  const base = isLight ? 0x33 : 0xd8
  const tint = (ink: number, shift: number, amount: number): number =>
    Math.round(base + (((ink >> shift) & 255) - base) * amount) << shift

  const perLine = (draw: (line: number) => number): number[] => lines.map((_, line) => draw(first + line))
  const glyphs = settle(lines, columns, room, look, first)
  const isLetter = new Uint8Array(columns * rows + 2)

  for (const { x, y } of glyphs) {
    isLetter[y * columns + x + 1] = 1

    // An empty braille cell, unlike a space, hides the window's eyes behind it.
    for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny += 1) {
      for (let nx = Math.max(0, x - 2); nx <= Math.min(columns - 1, x + 2); nx += 1) {
        words[(ny * columns + nx) * 3] = VOID
      }
    }
  }
  // An echo never touches a letter's side, so the gaps between words stay gaps.
  const mark = (x: number, y: number, char: number, ink: number): void => {
    const at = y * columns + x

    if (y < rows && isLetter[at] === 0 && isLetter[at + 1] === 0 && isLetter[at + 2] === 0) {
      words[at * 3] = char
      words[at * 3 + 1] = ink
    }
  }
  const echoed = perLine(line => joined('echo', level) * gustOf('echo', line, t, level))

  // The oldest echo first: where the letters stood a moment ago.
  for (const age of [2, 1]) {
    const shade = 0.72 - age * 0.2

    for (const { x, y, line, i, char } of settle(lines, columns, room, { t: t - age * 0.55, level }, first)) {
      const seen = shade * (echoed[line] ?? 0)

      if (seen > 0.06) {
        mark(x, y, char, inkOf(i * 0.012 + age * 0.16 - t * 0.09 + 0.4, seen, isLight))
      }
    }
  }

  // The wax that hangs from a letter, with a drop of the letter at its end.
  for (const { x, y, line, i, char, drip } of glyphs) {
    for (let down = 1; down <= drip; down += 1) {
      const ink = inkOf(i * 0.012 + line * 0.05 - t * 0.06 + down * 0.04, 0.92 - down * 0.11, isLight)
      mark(x, y + down, down === drip ? char : STRING, ink)
    }
  }
  const coloured = perLine(line => Math.min(1, joined('colour', level) * 1.4) * gustOf('colour', line, t, level))

  for (const { x, y, line, i, char } of glyphs) {
    const at = (y * columns + x) * 3
    const amount = coloured[line] ?? 0
    const glow = Math.sin(i * 0.11 + line * 0.6 - t * 1.1)
    const ink = inkOf(i * 0.012 + line * 0.05 - t * 0.06 + glow * 0.05, 0.9 + 0.09 * glow, isLight)
    words[at] = char
    words[at + 1] = tint(ink, 16, amount) | tint(ink, 8, amount) | tint(ink, 0, amount)
  }

  return words
}

export const prose = (lines: readonly string[], columns: number, room: Room, look: Look, first: number): string =>
  pack(proseWords(lines, columns, room, look, first))
