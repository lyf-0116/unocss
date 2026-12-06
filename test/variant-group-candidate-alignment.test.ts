import { createGenerator } from '@unocss/core'
import { splitCodeWithArbitraryVariants } from '@unocss/extractor-arbitrary-variants'
import presetWind3 from '@unocss/preset-wind3'
import transformerVariantGroup from '@unocss/transformer-variant-group'
import MagicString from 'magic-string'
import { beforeAll, describe, expect, it } from 'vitest'

const scenarios = [
  {
    name: 'basic groups and arbitrary grid values',
    source: '<div class="hover:(bg-red-500 p-4) md:(grid-cols-[auto_1fr] gap-8)"></div>',
    tokens: [
      'hover:bg-red-500',
      'hover:p-4',
      'md:grid-cols-[auto_1fr]',
      'md:gap-8',
    ],
    css: [
      'background-color:rgb(239 68 68',
      'padding:1rem;',
      'grid-template-columns:auto 1fr;',
      'gap:2rem;',
    ],
  },
  {
    name: 'quoted spaces and bracket underscores in one group',
    source: `<div class="hover:(content-['a b'] grid-cols-[1fr_2fr] p-4)"></div>`,
    tokens: [
      `hover:content-['a b']`,
      'hover:grid-cols-[1fr_2fr]',
      'hover:p-4',
    ],
    css: [
      `content:'a b';`,
      'grid-template-columns:1fr 2fr;',
      'padding:1rem;',
    ],
  },
  {
    name: 'quoted value containing literal brackets and spaces',
    source: `<div class="hover:(content-['[ a ]'] p-2)"></div>`,
    tokens: [
      `hover:content-['[ a ]']`,
      'hover:p-2',
    ],
    css: [
      `content:'[ a ]';`,
      'padding:0.5rem;',
    ],
  },
  {
    name: 'quoted spaces inside a nested arbitrary attribute selector',
    source: `<div class="[&[data-label="a b"]]:p-1"></div>`,
    tokens: [
      '[&[data-label="a b"]]:p-1',
    ],
    css: [
      `[data-label="a b"]{padding:0.25rem;}`,
    ],
    unexpectedTokens: ['b', 'a', '"a"', '"b"'],
  },
  {
    name: 'nested groups followed by a sibling group',
    source: '<div class="[&[open]]:(hover:([&[disabled]]:p-1 p-2)) focus:(m-1 m-2)"></div>',
    tokens: [
      '[&[open]]:hover:[&[disabled]]:p-1',
      '[&[open]]:hover:p-2',
      'focus:m-1',
      'focus:m-2',
    ],
    css: [
      '[disabled]:hover[open]{padding:0.25rem;}',
      ':hover[open]{padding:0.5rem;}',
      'margin:0.25rem;',
    ],
  },
]

describe('variant group candidate and expansion alignment', () => {
  let uno: Awaited<ReturnType<typeof createGenerator>>
  const transformer = transformerVariantGroup()

  beforeAll(async () => {
    uno = await createGenerator({ presets: [presetWind3()] })
  })

  it.each(scenarios)('$name', async ({ source, tokens, css, unexpectedTokens = [] }) => {
    const rewrite = new MagicString(source)
    await transformer.transform!(rewrite, 'App.vue', {} as any)
    const rewritten = rewrite.toString()

    const candidates = new Set(await uno.applyExtractors(rewritten))
    const directCandidates = new Set(splitCodeWithArbitraryVariants(rewritten))

    for (const token of tokens) {
      expect(candidates.has(token), `extractor candidate ${token}`).toBe(true)
      expect(directCandidates.has(token), `direct candidate ${token}`).toBe(true)
    }

    for (const token of unexpectedTokens)
      expect(candidates.has(token), `ghost candidate ${token}`).toBe(false)

    const result = await uno.generate(rewritten, { preflights: false, safelist: false })
    for (const token of tokens)
      expect(result.matched.has(token), `matched token ${token}`).toBe(true)

    for (const declaration of css)
      expect(result.css, declaration).toContain(declaration)

    for (const token of unexpectedTokens)
      expect(result.matched.has(token), `ghost matched token ${token}`).toBe(false)
  })
})
