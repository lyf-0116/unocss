import type { UnoGenerator } from '@unocss/core'
import type { Rule, Selector, SelectorList } from 'css-tree'
import type { ChildNode, Root } from 'postcss'
import { expandVariantGroup, notNull, regexScopePlaceholder, sortAndMergeStringifiedUtils } from '@unocss/core'
import { clone, generate, parse } from 'css-tree'
import postcss from 'postcss'

export async function parseApply(root: Root, uno: UnoGenerator, directiveName: string) {
  const promises: Promise<unknown>[] = []
  root.walkAtRules(directiveName, (rule) => {
    promises.push((async () => {
      if (!rule.parent)
        return

      const source = rule.source
      const classNames = expandVariantGroup(rule.params)
        .split(/\s+/g)
        .map(className => className.trim().replace(/\\/, ''))
      const parsed = (await Promise.all(
        classNames.map(i => uno.parseToken(i, '-')),
      ))
        .filter(notNull)
        .flat()

      // Share the generator's ordering and selector merging so the emitted CSS keeps the same
      // cascade as the CSS generated for the matching classes (dark variants, hover, at-rules).
      const utils = sortAndMergeStringifiedUtils(parsed, {
        getParentOrder: parent => uno.getParentOrder(parent),
        leftToRight: uno.config.variantApplyOrder === 'left-to-right',
        emissionOrder: true,
      })

      if (!utils.length)
        return

      const parentAfterNodes: ChildNode[] = []

      for (const i of utils) {
        const [, _selector, body, parent] = i
        const selector = _selector?.replace(regexScopePlaceholder, ' ') || _selector

        if (parent || (selector && selector !== '.\\-' && !selector.startsWith('@property'))) {
          const node = parse(rule.parent.toString(), {
            context: 'rule',
          }) as Rule
          let newSelector = generate(node.prelude)
          if (selector && selector !== '.\\-') {
            const selectorAST = parse(selector, {
              context: 'selector',
            }) as Selector

            const prelude = clone(node.prelude) as SelectorList

            prelude.children.forEach((child) => {
              const parentSelectorAst = clone(selectorAST) as Selector
              parentSelectorAst.children.forEach((i) => {
                if (i.type === 'ClassSelector' && i.name === '\\-')
                  Object.assign(i, clone(child))
              })
              Object.assign(child, parentSelectorAst)
            })
            newSelector = generate(prelude)
          }
          let css = `${newSelector}{${body}}`
          if (parent)
            css = `${parent}{${css}}`

          const css_parsed = postcss.parse(css)
          css_parsed.walkDecls((declaration) => {
            declaration.source = source
          })
          parentAfterNodes.push(...css_parsed.nodes)
        }
        else {
          const css = postcss.parse(body)
          css.walkDecls((declaration) => {
            declaration.source = source
          })
          rule.parent.insertAfter(rule, css)
        }
      }
      rule.parent.after(parentAfterNodes)
      rule.remove()
    })())
  })
  await Promise.all(promises)
}
