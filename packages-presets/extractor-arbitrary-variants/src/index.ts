import type { Extractor } from '@unocss/core'
import { isValidSelector, splitCode } from '@unocss/core'
import { arbitraryPropertyRE, quotedArbitraryValuesRE } from '#integration/constants'

import { removeSourceMap } from './source-map'

export { arbitraryPropertyRE, quotedArbitraryValuesRE }

const arbitraryPropertyCandidateRE
  = /^\[(?:\\\W|[\w-]){1,64}:['"]?\S{1,64}?['"]?\]$/

export function splitCodeWithArbitraryVariants(code: string): string[] {
  const result: string[] = []

  for (const match of code.matchAll(arbitraryPropertyRE)) {
    if (match.index !== 0 && !/^[\s'"`]/.test(code[match.index! - 1] ?? ''))
      continue

    result.push(match[0])
  }

  for (const match of code.matchAll(quotedArbitraryValuesRE))
    result.push(match[0])

  if (!code)
    return result

  for (const match of splitCode(code)) {
    if (isValidSelector(match) && !arbitraryPropertyCandidateRE.test(match))
      result.push(match)
  }

  return result
}

export function extractorArbitraryVariants(): Extractor {
  return {
    name: '@unocss/extractor-arbitrary-variants',
    order: 0,
    extract({ code }) {
      return splitCodeWithArbitraryVariants(removeSourceMap(code))
    },
  }
}
