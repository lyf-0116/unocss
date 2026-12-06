import { readFile } from 'node:fs/promises'
import { expandVariantGroup, splitVariantGroupBody } from '@unocss/core'
import { describe, expect, it } from 'vitest'
import { quotedArbitraryValuesRE, splitCodeWithArbitraryVariants } from '../src/index'
import { removeSourceMap } from '../src/source-map'

describe('removeSourceMap()', () => {
  it('should remove the source map from the code', () => {
    const code = 'console.log("Hello, world!");\n//# sourceMappingURL=app.js.map\n'
    expect(removeSourceMap(code)).toMatchInlineSnapshot(`
      "console.log("Hello, world!");
      "
    `)
  })

  it('should return the code unchanged if it does not contain a source map', () => {
    const code = 'console.log("Hello, world!");\n'
    expect(removeSourceMap(code)).toBe(code)
  })
})

describe('quotedArbitraryValuesRE', () => {
  it('should match within reasonable time', async () => {
    const code = await readFile(`${process.cwd()}/test/assets/regex-dos.ts`, { encoding: 'utf-8' })
    quotedArbitraryValuesRE.test(code)
  })
})

describe('splitCodeWithArbitraryVariants()', () => {
  it('extracts quoted attribute selectors behind a class or pseudo-class prefix', () => {
    const code = [
      `<div class='[&_.recharts-cartesian-grid_line[stroke="#ccc"]]:hidden'></div>`,
      `<button class="[&_svg:not([class*='size-'])]:size-4"></button>`,
    ].join('\n')

    expect(splitCodeWithArbitraryVariants(code)).toEqual(
      expect.arrayContaining([
        '[&_.recharts-cartesian-grid_line[stroke="#ccc"]]:hidden',
        `[&_svg:not([class*='size-'])]:size-4`,
      ]),
    )
  })

  it('keeps extracting quoted attribute selectors without such a prefix', () => {
    const code = `<div class='[&_[stroke="#ccc"]]:hidden [&_tag[stroke="#ccc"]]:hidden'></div>`

    expect(splitCodeWithArbitraryVariants(code)).toEqual(
      expect.arrayContaining([
        '[&_[stroke="#ccc"]]:hidden',
        '[&_tag[stroke="#ccc"]]:hidden',
      ]),
    )
  })

  it.each([
    'hover:(bg-red-500 p-4)',
    'md:(grid-cols-[auto_1fr] gap-8)',
    'hover:(grid-cols-[1fr_2fr] p-2)',
    'content-[\'a b\']',
    'hover:(content-[\'a b\'] p-2)',
    'hover:(content-["a b"] p-2)',
    'hover:(content-[\'[ a ]\'] p-2)',
    'hover:(content-["[ a ]"] p-2)',
    '[&[data-label="a b"]]:p-1',
    '[&[open]]:(hover:([&[disabled]]:p-1 p-2)) focus:(m-1 m-2)',
    'hover:(content-[\'a b\'] p-2) hover:(grid-cols-[1fr_2fr] gap-8)',
  ])('aligns candidates with variant-group expansion: %s', (source) => {
    const expanded = expandVariantGroup(source)
    const expected = splitVariantGroupBody(expanded).map(item => item.value)
    const candidates = new Set(splitCodeWithArbitraryVariants(expanded))

    expect([...candidates].sort()).toEqual([...expected].sort())
  })
})
