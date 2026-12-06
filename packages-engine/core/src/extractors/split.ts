import type { Extractor } from '../types'
import { scanClassTokens } from '../utils/class-tokenizer'

export const defaultSplitRE = /[\\:]?[\s'"`;{}]+/g
export const splitWithVariantGroupRE = /([\\:]?[\s"'`;<>]|:\(|\)"|\)\s)/g
const legacySeparatorCharRE = /[\s'"`;{}]/

export function splitCode(code: string): string[] {
  const tokens = scanClassTokens(code, (char, { bracketDepth }) => {
    if (!legacySeparatorCharRE.test(char))
      return false
    // Keep spaces inside arbitrary brackets as part of the value, but retain
    // the historical source-delimiter behavior for punctuation such as the
    // semicolons in HTML entities.
    return bracketDepth === 0 || !/\s/.test(char)
  })
  const result = tokens.map((token) => {
    const end = token.index + token.value.length
    const followedBySeparator = end < code.length && legacySeparatorCharRE.test(code[end])
    if (!followedBySeparator)
      return token.value

    // Keep the historical splitter's behavior of consuming one optional
    // `:` or `\` attached to the beginning of a separator run.
    const lastChar = code[end - 1]
    return lastChar === ':' || lastChar === '\\' ? token.value.slice(0, -1) : token.value
  })

  // String.split keeps empty boundary segments for leading/trailing matches.
  // Extractors consume these through a Set, but some existing snapshots observe
  // the first empty candidate from the default splitter.
  if (code.length === 0)
    return ['']
  if (legacySeparatorCharRE.test(code[0] ?? ''))
    result.unshift('')
  if (legacySeparatorCharRE.test(code[code.length - 1] ?? ''))
    result.push('')
  return result
}

export const extractorSplit: Extractor = {
  name: '@unocss/core/extractor-split',
  order: 0,
  extract({ code }) {
    return splitCode(code)
  },
}

export { extractorSplit as extractorDefault }
