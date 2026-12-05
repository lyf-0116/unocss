import type { CssNode, Rule, Selector, SelectorList } from 'css-tree'
import type { TransformerDirectivesContext } from './types'
import { expandVariantGroup, notNull, regexScopePlaceholder, sortAndMergeStringifiedUtils } from '@unocss/core'
import { clone, generate, List, parse } from 'css-tree'
import { transformDirectives } from './transform'

export async function handleApply(ctx: TransformerDirectivesContext, node: Rule) {
  const { code, uno, options, filename } = ctx

  await Promise.all(
    node.block.children.map(async (childNode) => {
      if (childNode.type === 'Raw')
        return transformDirectives(code, uno, options, filename, childNode.value, childNode.loc!.start.offset)
      await parseApply(ctx, node, childNode)
    }).toArray(),
  )
}

export async function parseApply({ code, uno, applyVariable }: TransformerDirectivesContext, node: Rule, childNode: CssNode) {
  const original = code.original

  let body: string | undefined
  if (childNode.type === 'Atrule' && childNode.name === 'apply' && childNode.prelude && childNode.prelude.type === 'Raw') {
    body = removeQuotes(childNode.prelude.value.trim())
  }

  else if (childNode!.type === 'Declaration' && applyVariable.includes(childNode.property) && (childNode.value.type === 'Value' || childNode.value.type === 'Raw')) {
    // Get raw value of the declaration
    // as csstree would try to parse the content with operators, but we don't need them.
    let rawValue = original.slice(
      childNode.value.loc!.start.offset,
      childNode.value.loc!.end.offset,
    ).trim()
    rawValue = removeQuotes(rawValue)
    const items = rawValue
      .split(/\s+/g)
      .filter(Boolean)
      .map(i => removeQuotes(i))
    body = items.join(' ')
  }

  if (!body)
    return

  body = removeComments(body)

  const classNames = expandVariantGroup(body)
    .split(/\s+/g)
    .map(className => className.trim().replace(/\\/, ''))

  const properties = new Map()
  const parsed = (await Promise.all(classNames.map(i => uno.parseToken(i, '-'))))
    .filter(notNull)
    .flat()

  // The `properties` layer is hoisted in front of the rules below, otherwise its variable
  // declarations could end up after the rules that consume them.
  for (const item of parsed.filter(i => i[4]?.layer === 'properties'))
    properties.set(item[1], item[2])

  // Share the generator's ordering and selector merging so the emitted CSS keeps the same
  // cascade as the CSS generated for the matching classes (dark variants, hover, at-rules).
  const utils = sortAndMergeStringifiedUtils(parsed, {
    getParentOrder: parent => uno.getParentOrder(parent),
    leftToRight: uno.config.variantApplyOrder === 'left-to-right',
    emissionOrder: true,
  })

  if (!utils.length)
    return

  let semicolonOffset = original[childNode.loc!.end.offset] === ';'
    ? 1
    : original[childNode.loc!.end.offset] === '@'
      ? -1
      : 0

  for (const i of utils) {
    const [, _selector, body, parent, meta] = i
    const selectorOrGroup = _selector?.replace(regexScopePlaceholder, ' ') || _selector
    const shouldUseSelector = selectorOrGroup && selectorOrGroup !== '.\\-'

    if (parent || shouldUseSelector || meta?.noMerge) {
      let newSelector = generate(node.prelude)
      const className = code.slice(node.prelude.loc!.start.offset, node.prelude.loc!.end.offset)
      if (meta?.noMerge) {
        newSelector = selectorOrGroup!
      }
      else if (shouldUseSelector) {
        // use rule context since it could be a selector(.foo) or a selector group(.foo, .bar)
        const ruleAST = parse(`${selectorOrGroup}{}`, {
          context: 'rule',
        }) as Rule

        const prelude = clone(node.prelude) as SelectorList

        prelude.children?.forEach((child) => {
          const selectorListAst = clone(ruleAST.prelude) as SelectorList
          const classSelectors: List<CssNode> = new List()

          selectorListAst?.children?.forEach((selectorAst) => {
            classSelectors.appendList((selectorAst as Selector)?.children?.filter(i => i.type === 'ClassSelector' && i.name === '\\-'))
          })
          classSelectors.forEach(i => Object.assign(i, clone(child)))

          Object.assign(child, selectorListAst)
        })
        newSelector = generate(prelude)
      }

      const selector = newSelector.includes('.\\-') ? className.split(',').map(e => newSelector.replace(/.\\-/g, e.trim())).join(',') : newSelector
      let css = `${selector}{${body}}`

      if (parent) {
        if (parent.includes(' $$ ')) {
          // split '&&'
          const [first, ...parentSelectors] = parent.split(' $$ ').reverse()
          css = `${parentSelectors.reduce((p, c, i) => i === parentSelectors.length - 1 ? `${p}{${c}{${css}}}${'}'.repeat(i)}` : `${p}{${c}`, first)}`
        }
        else if (parent === '.\\-') {
          css = `${className}{${css}}`
        }
        else {
          css = `${parent}{${css}}`
        }
      }
      semicolonOffset = 0
      code.appendLeft(node.loc!.end.offset, css)
    }
    else {
      // If nested css was scoped, put them last.
      if (body.includes('@'))
        code.appendRight(original.length, body)
      else
        code.appendRight(childNode!.loc!.end.offset + semicolonOffset, body)
    }
  }

  const propertyCss = Array.from(properties)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([property, value]) => `${property}{${value}}`)
    .join('')

  code.appendLeft(0, propertyCss)

  code.remove(
    childNode!.loc!.start.offset,
    childNode!.loc!.end.offset + semicolonOffset,
  )
}

function removeQuotes(value: string) {
  return value.replace(/^(['"])(.*)\1$/, '$2')
}

function removeComments(value: string) {
  return value.replace(/(\/\*(?:.|\n)*?\*\/)|(\/\/.*)/g, '')
}
