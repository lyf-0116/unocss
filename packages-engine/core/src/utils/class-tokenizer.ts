export interface ClassTokenSpan {
  index: number
  value: string
}

export interface ClassTokenScanState {
  bracketDepth: number
  inQuote: boolean
}

/**
 * Split class-like text while keeping quoted values and nested square brackets
 * intact. The state machine is shared by variant-group body expansion and the
 * generic source candidate splitter so both ends cannot disagree about where a
 * utility ends.
 */
export function scanClassTokens(
  input: string,
  isSeparator: (char: string, state: ClassTokenScanState) => boolean,
): ClassTokenSpan[] {
  const items: ClassTokenSpan[] = []
  let start = -1
  let bracketDepth = 0
  let quote = ''
  let escaped = false

  const push = (end: number) => {
    if (start >= 0)
      items.push({ index: start, value: input.slice(start, end) })
    start = -1
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i]

    if (quote) {
      if (escaped)
        escaped = false
      else if (char === '\\')
        escaped = true
      else if (char === quote)
        quote = ''
      continue
    }

    // Quoted values are only protected inside square brackets, mirroring the
    // arbitrary-value grammar. Brackets inside a quoted value are literal.
    if (bracketDepth > 0 && (char === '\'' || char === '"')) {
      if (start < 0)
        start = i
      quote = char
      continue
    }

    if (char === '[') {
      if (start < 0)
        start = i
      bracketDepth++
      continue
    }

    if (char === ']') {
      if (start < 0)
        start = i
      if (bracketDepth > 0)
        bracketDepth--
      continue
    }

    if (isSeparator(char, { bracketDepth, inQuote: quote !== '' }))
      push(i)
    else if (start < 0)
      start = i
  }

  push(input.length)
  return items
}
