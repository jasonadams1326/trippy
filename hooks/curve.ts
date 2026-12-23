import type { Show } from '../types'

// The strength curve: pure functions of a show and the time, in milliseconds.
const START = 4_000
const RISE = 180_000
const HOLD = 240_000
const FADE = 180_000
const JUMP = 2_000

export const LEVELS = [1, 2, 3, 4, 5]

export const isFull = (show: Show): boolean => show.power === 5
const riseOf = (show: Show): number => (isFull(show) ? JUMP : RISE)
export const endOf = (show: Show): number => show.startedAt + riseOf(show) + HOLD + FADE

export const smooth = (v: number): number => {
  const t = Math.min(1, Math.max(0, v))

  return t * t * (3 - 2 * t)
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t

const TOPS = [0, 0.2, 0.38, 0.58, 0.8, 1]

/** The strength a show reaches at its fullest, 0 to 1. */
export const topOf = (power: number): number => TOPS[power] ?? 0

/** How strong the show is now, 0 (off) to 1. Continuous, so nothing jumps. */
export const levelOf = (show: Show, now: number): number => {
  const t = now - show.startedAt
  const top = topOf(show.power)
  const rise = riseOf(show)

  if (t < 0 || t >= rise + HOLD + FADE) {
    return 0
  }

  if (t >= rise + HOLD) {
    return top * (1 - smooth((t - rise - HOLD) / FADE))
  }

  if (isFull(show)) {
    return mix(show.from, top, smooth(t / JUMP))
  }
  // A lower level than the one before is reached in the first seconds.
  const first = Math.min(top, Math.max(show.from, 0.14 + top * 0.4))

  return t < START
    ? mix(show.from, first, smooth(t / START))
    : mix(first, top, smooth((t - START) / (RISE - START)))
}

export const phaseOf = (show: Show, now: number): string => {
  const t = now - show.startedAt

  return t < riseOf(show) ? 'building' : t < riseOf(show) + HOLD ? 'steady' : 'fading'
}

/** `level 5 · 6:20 left` */
export const labelOf = (show: Show, now: number): string => {
  const s = Math.max(0, Math.ceil((endOf(show) - now) / 1000))

  return `level ${show.power} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} left`
}
