import { MOST_LINES } from './paint'

// A message's markdown, split into prose that can wave and the rest that must
// stay as it is: code, tables, links and characters wider than one cell.
export type Part = { kind: 'wave'; lines: string[] } | { kind: 'still'; text: string }

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const STILL = /\]\(|https?:|file:|^\s*\||\|\s*:?-{3,}|^\s*<|^\s*\[[^\]]+\]:|\$\$|\\|^ {4,}(?![-*+] |\d+[.)] )/
const RANGES = [
  [0x20, 0x7e], [0xa1, 0xac], [0xae, 0x2ff], [0x370, 0x482], [0x48a, 0x52f], [0x2010, 0x2027],
  [0x2030, 0x205e], [0x20a0, 0x20bf], [0x2190, 0x21ff], [0x2200, 0x22ff], [0x2500, 0x25fc],
]

/** Whether every character takes one cell, as a Raster needs. */
export const isNarrow = (text: string): boolean =>
  [...text].every(char => {
    const code = char.codePointAt(0) ?? 0

    return RANGES.some(([from = 0, to = 0]) => code >= from && code <= to)
  })

/** The words without their markdown marks; what is in backticks is kept as it is. */
export const plainOf = (line: string): string =>
  line
    .split(/(`+[^`]+`+)/)
    .map(part =>
      part.startsWith('`') && part.endsWith('`') && part.length > 2
        ? part.replace(/^`+|`+$/g, '')
        : part
            .replace(/^(\s*)#{1,6}\s+/, '$1')
            .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
            .replace(/(^|[^\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '$1$2')
            .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1'),
    )
    .join('')

/** Breaks a line at its spaces; the rows after the first keep a list's indent. */
export const wrap = (line: string, width: number): string[] => {
  const marker = /^\s*(?:(?:[-*+•>]|\d+[.)])\s+)?/.exec(line)?.[0] ?? ''
  const indent = ' '.repeat(Math.min(marker.length, width >> 1))
  const rows: string[] = []
  let rest = line.trimEnd()

  while (rest.length > width) {
    const space = rest.lastIndexOf(' ', width)
    const at = space > indent.length && rest.slice(0, space).trim() !== '' ? space : width
    rows.push(rest.slice(0, at).trimEnd())
    rest = indent + rest.slice(at).trimStart()
  }
  rows.push(rest)

  return rows
}


/** The parts of a message in order, its prose broken into rows of `width`. */
export const partsOf = (markdown: string, width: number): Part[] => {
  const blocks: string[][] = [[]]
  let fence = ''

  for (const line of markdown.normalize('NFC').replace(/\t/g, '  ').split('\n')) {
    const mark = FENCE.exec(line)?.[1] ?? ''
    const isOpening = fence === '' && mark !== ''

    if (isOpening) {
      blocks.push([])
      fence = mark
    } else if (fence === '' && line.trim() === '') {
      blocks.push([])
      continue
    }
    blocks.at(-1)?.push(line)

    if (!isOpening && fence !== '' && mark.startsWith(fence) && line.trim() === mark) {
      fence = ''
      blocks.push([])
    }
  }
  const parts: Part[] = []

  for (const block of blocks.filter(lines => lines.length > 0)) {
    const last = parts.at(-1)

    if (FENCE.test(block[0] ?? '') || block.some(line => STILL.test(line) || !isNarrow(line))) {
      const text = block.join('\n')

      if (last?.kind === 'still') {
        last.text += `\n\n${text}`
      } else {
        parts.push({ kind: 'still', text })
      }
      continue
    }
    const lines = block.flatMap(line => wrap(plainOf(line), width))

    if (last?.kind === 'wave' && last.lines.length + lines.length < MOST_LINES) {
      last.lines.push('', ...lines)
    } else if (lines.length <= MOST_LINES) {
      parts.push({ kind: 'wave', lines })
    } else {
      parts.push({ kind: 'still', text: block.join('\n') })
    }
  }

  return parts
}
