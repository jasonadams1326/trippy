import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Show } from '../types'
import { band, prose, rainbow, roomFor, rowsOf, sky, tail, wrapFor } from './paint'
import type { Look, Room } from './paint'
import { LEVELS, endOf, isFull, labelOf, levelOf, phaseOf } from './curve'
import { partsOf } from './words'

// Nothing here writes a setting, a theme or a file: every effect is a drawing
// of the session's own, so it is gone when the show, or the process, is.
const show = atom({ plugin: 'trippy', key: 'show' } as const, null, { shape: 'show-1' })
const beat = atom({ plugin: 'trippy', key: 'beat' } as const, 0)

const FRAME = 125 // eight frames a second for the band and the spinner
const SKY_EVERY = 2 // and four for the window, where a ring moves a dot a frame
const TAIL = 24
const USAGE = '/trippy turns it on and off. Levels are 1 to 5: /trippy 3. Also /trippy status.'

type Seat = { requestId: string; columns: number; rows: number }
type Verse = { requestId: string; key: string; columns: number; lines: string[]; room: Room; first: number }
type Clock = { cancel: () => void }

let now: Show | null = null
let timer: Clock | null = null
let isLight = false
let isBusy = false
let frame = 0
let skySeat: Seat | null = null
let bandSeat: Seat | null = null
const tails = new Map<string, Seat>()
// The waving parts of each message the window shows now, by message.
const verses = new Map<string, Verse[]>()

/** Where a part of a message stands in the tides: its own place, always the same. */
const placeOf = (id: string, part: number): number =>
  ([...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 997, 7) + part * 11) % 997

const lookAt = (one: Show, ms: number): Look => ({
  t: (ms % 86_400_000) / 1000,
  level: levelOf(one, ms),
  isLight,
})
const rowsFor = (one: Show): number => Math.max(2, one.power)

const stop = (): void => {
  timer?.cancel()
  timer = null
  now = null
  skySeat = null
  bandSeat = null
  tails.clear()
  verses.clear()
}

const reset = async ($: EngineInterface): Promise<void> => {
  stop()
  await update($, show, () => null)
}

const draw = async ($: EngineInterface): Promise<void> => {
  const one = now

  if (one === null) {
    return
  }
  const ms = await $.clock.now()

  if (ms >= endOf(one)) {
    await reset($)

    return
  }
  const look = lookAt(one, ms)
  const jobs: Promise<unknown>[] = []
  frame += 1

  if (skySeat !== null && frame % SKY_EVERY === 0) {
    const { requestId, columns, rows } = skySeat
    jobs.push($.ui.blit({ requestId, key: 'sky', columns, rows, cells: sky(columns, rows, look) }))
  }

  if (bandSeat !== null) {
    const { requestId, columns, rows } = bandSeat
    jobs.push($.ui.blit({ requestId, key: 'band', columns, rows, cells: band(columns, rows, look, labelOf(one, ms)) }))
  }

  for (const [id, seat] of tails) {
    jobs.push(
      $.ui.blit({ requestId: seat.requestId, key: 'tail', cells: tail(TAIL, look) }).then(answer => {
        if (answer.deny !== undefined) {
          tails.delete(id)
        }
      }),
    )
  }

  for (const [id, parts] of verses) {
    for (const { requestId, key, columns, lines, room, first } of parts) {
      const rows = rowsOf(lines.length, room)
      jobs.push(
        $.ui.blit({ requestId, key, columns, rows, cells: prose(lines, columns, room, look, first) }).then(answer => {
          if (answer.deny !== undefined) {
            verses.delete(id)
          }
        }),
      )
    }
  }

  if (frame % 4 === 1) {
    jobs.push(update($, beat, () => frame))
  }
  await Promise.allSettled(jobs)
}

const run = async ($: EngineInterface, one: Show): Promise<void> => {
  now = one
  const theme = (await $.config.list()).find(row => row.key === 'theme')
  isLight = String(theme?.value).startsWith('light')
  timer ??= $.clock.every(FRAME, async () => {
    if (!isBusy) {
      isBusy = true
      await draw($).finally(() => {
        isBusy = false
      })
    }
  })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'trippy',
      description: 'Go trippy: the terminal breathes, waves and melts for ten minutes',
      argumentHint: '[1-5|status|off]',
      immediate: true,
      isTerminalOnly: true,
    })
    // After a reload mid-show the state is still there, and the timer is not.
    const held = await read($, show)

    if (held !== null) {
      await run($, held)
    }

    return next(e)
  })

  on('command.run', { command: 'trippy' }, async ($, e) => {
    // A toast and an empty answer: a command with a text of its own would be
    // recorded, and ride along in every later request to the model.
    const say = (text: string) => {
      $.ui.toast(text, { timeoutMs: 6000 })

      return {}
    }
    const word = e.args.trim().toLowerCase()
    const ms = await $.clock.now()
    const held = await read($, show)
    const current = held !== null && ms < endOf(held) ? held : null

    if (word === 'off' || (word === '' && current !== null)) {
      await reset($)

      return say('Off.')
    }

    if (word === 'status') {
      return say(current === null ? `Nothing running. ${USAGE}` : `${labelOf(current, ms)} · ${phaseOf(current, ms)}`)
    }
    const power = word === '' ? 1 : Number(word)

    if (!LEVELS.includes(power)) {
      return say(USAGE)
    }

    if ((await $.config.list()).some(row => row.key === 'reduceMotion' && row.value === true)) {
      return say('Reduce motion is on in /config, so nothing will move. Turn it off there first.')
    }
    const begun: Show = {
      power,
      startedAt: ms,
      from: current === null ? 0 : levelOf(current, ms),
    }
    await update($, show, () => begun)
    await run($, begun)
    const where = e.presentation.isFullscreen ? '' : ' Only the band, spinner and status line can move here; the whole window needs fullscreen mode.'

    return say(`${labelOf(begun, ms)}.${isFull(begun) ? ' Full strength.' : ''}${where}`)
  })

  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    const one = await read($, show)

    if (one === null || e.surface !== 'terminal') {
      return next(e)
    }
    const { Raster } = $.ui.resolve(e)
    const columns = Math.min(512, e.props.columns)
    const rows = Math.min(256, e.props.rows)
    skySeat = { requestId: e.requestId, columns, rows }

    return <Raster key="sky" columns={columns} rows={rows} cells={sky(columns, rows, lookAt(one, await $.clock.now()))} />
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const one = await read($, show)
    const rows = one === null ? 0 : Math.min(rowsFor(one), e.props.maxRows)

    if (one === null || e.surface !== 'terminal' || e.props.hasSurvey || rows < 1) {
      bandSeat = null

      return next(e)
    }
    const { Raster } = $.ui.resolve(e)
    const columns = Math.min(512, Math.max(1, e.props.bodyColumns))
    const ms = await $.clock.now()
    bandSeat = e.props.isCollapsed ? null : { requestId: e.requestId, columns, rows }

    return <Raster key="band" columns={columns} rows={rows} cells={band(columns, rows, lookAt(one, ms), labelOf(one, ms))} />
  })

  // The words in the chat. What is stored, copied and sent stays as written.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const one = await read($, show)
    const room = roomFor(one?.power ?? 0)
    const { text, onScreen, isFirstOfReply, isSummary } = e.props
    const columns = Math.min(512, (e.viewport?.columns ?? 0) - 4)
    verses.delete(e.requestId)

    // `onScreen` is absent outside fullscreen, where a drawn row cannot move.
    if (one === null || room === null || e.surface !== 'terminal' || onScreen === undefined || isSummary || columns < 40) {
      return next(e)
    }
    const parts = partsOf(text, wrapFor(columns))

    if (!parts.some(part => part.kind === 'wave')) {
      return next(e)
    }
    const { Box, Markdown, Raster, Text } = $.ui.resolve(e)
    const look = lookAt(one, await $.clock.now())

    if (onScreen !== null) {
      verses.set(
        e.requestId,
        parts.flatMap((part, i) =>
          part.kind === 'wave' ? [{ requestId: e.requestId, key: `verse-${i}`, columns, lines: part.lines, room, first: placeOf(e.requestId, i) }] : [],
        ),
      )
    }

    return (
      <Box flexDirection="row">
        <Box paddingTop={parts[0]?.kind === 'wave' ? room.up : 1}>
          <Text>{isFirstOfReply ? '⏺ ' : '  '}</Text>
        </Box>
        <Box flexDirection="column" paddingTop={parts[0]?.kind === 'wave' ? 0 : 1}>
          {parts.map((part, i) =>
            part.kind === 'wave' ? (
              <Raster
                key={`verse-${i}`}
                columns={columns}
                rows={rowsOf(part.lines.length, room)}
                cells={prose(part.lines, columns, room, look, placeOf(e.requestId, i))}
              />
            ) : (
              <Markdown text={part.text} />
            ),
          )}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const one = await read($, show)

    if (one === null || e.surface !== 'terminal') {
      return next(e)
    }
    const { Box, Raster } = $.ui.resolve(e)
    tails.set(e.requestId, { requestId: e.requestId, columns: TAIL, rows: 1 })

    return (
      <Box flexDirection="column">
        {await next(e)}
        <Box paddingLeft={2}>
          <Raster key="tail" columns={TAIL} rows={1} cells={tail(TAIL, lookAt(one, await $.clock.now()))} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const one = await read($, show)

    if (one === null || e.props.text === null) {
      return next(e)
    }
    await read($, beat)

    return next({ ...e, props: { ...e.props, text: rainbow(e.props.text, lookAt(one, await $.clock.now())) } })
  })
}
