import type { AutoCompleteExtractor } from '@unocss/core'
import type { AttributifyOptions } from '.'
import { strippedBindingPrefixes } from './extractor'
import { variantsRE } from './variant'

// eslint-disable-next-line regexp/no-super-linear-backtracking, regexp/no-dupe-disjunctions
const elementRE = /(<\w[\w:.$-]*\s)((?:'[^>']*'|"[^>"]*"|`[^>`]*`|\{[^>}]*\}|[^>]*?)*)/g
// Keep the attribute-name character class in sync with `valuedAttributeRE`
// in `./extractor.ts`, so the build and autocomplete parse the same names.
// The value group intentionally stays open (no closing quote required) to keep
// completing while the user is still typing the attribute value.

const valuedAttributeRE = /(\?|(?!\d|-{2}|-\d)[\w\u00A0-\uFFFF:!%.~<-]+)(?:=("[^"]*|'[^']*))?/g
const splitterRE = /[\s'"`;>]+/g

export function autocompleteExtractorAttributify(options?: AttributifyOptions): AutoCompleteExtractor {
  return {
    name: 'attributify',
    extract: ({ content, cursor }) => {
      const matchedElements = content.matchAll(elementRE)
      let attrs: string | undefined
      let elPos = 0
      for (const match of matchedElements) {
        const [, prefix, content] = match
        const currentPos = match.index! + prefix.length
        if (cursor > currentPos && cursor <= currentPos + content.length) {
          elPos = currentPos
          attrs = content
          break
        }
      }
      if (!attrs)
        return null

      const matchedAttributes = attrs.matchAll(valuedAttributeRE)
      let attrsPos = 0
      let attrName: string | undefined
      let attrValues: string | undefined
      let attrValuePos = 0
      for (const match of matchedAttributes) {
        const [matched, rawName, rawValue] = match
        const currentPos = elPos + match.index!
        if (cursor > currentPos && cursor <= currentPos + matched.length) {
          attrsPos = currentPos
          attrName = rawName
          attrValuePos = rawValue ? currentPos + matched.indexOf(rawValue) + 1 : 0
          attrValues = rawValue?.slice(1)
          break
        }
      }
      if (!attrName)
        return null

      // Strip Vue binding prefixes (`:` and `v-bind:`) exactly like the
      // extractor does, so shorthand bindings such as `<div :p="x-4">` complete.
      let bindingPrefixLength = 0
      for (const prefix of strippedBindingPrefixes) {
        if (attrName.startsWith(prefix)) {
          bindingPrefixLength = prefix.length
          attrName = attrName.slice(prefix.length)
          break
        }
      }

      if (attrName === 'class' || attrName === 'className')
        return null

      const hasPrefix = !!options?.prefix && attrName.startsWith(options.prefix)
      if (options?.prefixedOnly && !hasPrefix)
        return null

      const configPrefixLength = hasPrefix ? options.prefix!.length : 0
      const attrNameWithoutPrefix = hasPrefix ? attrName.slice(configPrefixLength) : attrName

      if (attrValues === undefined) {
        // Mirror `extractorAttributify`: bare, non-valued attributes only
        // produce a utility when `nonValuedAttribute` is enabled.
        if (options?.nonValuedAttribute === false)
          return null

        return {
          extracted: attrNameWithoutPrefix,
          resolveReplacement(suggestion) {
            return {
              start: attrsPos + bindingPrefixLength + configPrefixLength,
              end: attrsPos + bindingPrefixLength + attrName!.length,
              replacement: suggestion,
            }
          },
        }
      }

      // Find the token under the cursor using full-string offsets only, so the
      // range stays identical no matter where the cursor sits. A cursor on a
      // separator or right after the opening quote resolves to an empty token
      // with a zero-width range instead of swallowing a neighbouring token.
      const relativeCursor = cursor - attrValuePos
      let tokenStart = 0
      let tokenEnd = attrValues.length
      if (relativeCursor <= 0) {
        tokenEnd = 0
      }
      else {
        for (const separator of attrValues.matchAll(splitterRE)) {
          const separatorStart = separator.index!
          if (relativeCursor <= separatorStart) {
            tokenEnd = separatorStart
            break
          }
          tokenStart = separatorStart + separator[0].length
        }
        if (relativeCursor > tokenEnd)
          tokenStart = tokenEnd = attrValues.length
      }
      const value = attrValues.slice(tokenStart, tokenEnd)
      const currentPos = tokenStart

      const [, variants = '', body] = value.match(variantsRE) || []

      // Self-referencing values resolve to the bare attribute name on the build
      // side: `~` always does, and `true` does when `trueToNonValued` is set.
      if (body === '~' || (options?.trueToNonValued && body === 'true')) {
        return {
          extracted: `${variants}${attrNameWithoutPrefix}`,
          resolveReplacement() {
            return {
              start: attrValuePos + tokenStart,
              end: attrValuePos + tokenEnd,
              replacement: value,
            }
          },
        }
      }

      // Mirror the ambiguous-value branching in `variantAttributify`. A value
      // like `hover:10` is resolved on the build side to both `hover:border-10`
      // and `border-hover:10`, so expose both readings to the autocomplete.
      let extraExtracted: string[] | undefined
      let secondaryBase: string | undefined
      let secondaryLabelBase: string | undefined
      if (variants && /^[\d.]+$/.test(body)) {
        const variantParts = variants.split(/([^:]*:)/g).filter(Boolean)
        const movedVariant = variantParts.pop()!
        const remainingVariants = variantParts.join('')
        secondaryBase = `${remainingVariants}${attrNameWithoutPrefix}-${movedVariant}`
        secondaryLabelBase = `${remainingVariants}${attrNameWithoutPrefix}-`
        extraExtracted = [
          `${secondaryBase}${body}`,
        ]
      }

      const primaryBase = `${variants}${attrNameWithoutPrefix}-`
      return {
        extracted: `${variants}${attrNameWithoutPrefix}-${body}`,
        extraExtracted,
        transformSuggestions(suggestions) {
          const formatted = suggestions.map((suggestion) => {
            if (suggestion.startsWith(primaryBase))
              return variants + suggestion.slice(primaryBase.length)
            if (secondaryBase && suggestion.startsWith(secondaryBase))
              return suggestion.slice(secondaryLabelBase!.length)
            return suggestion
          })
          return [...new Set(formatted)]
        },
        resolveReplacement(suggestion) {
          const replacement = secondaryBase && suggestion.startsWith(secondaryBase)
            ? suggestion.slice(secondaryLabelBase!.length)
            : variants + suggestion.slice(primaryBase.length)
          return {
            start: currentPos + attrValuePos,
            end: currentPos + attrValuePos + value!.length,
            replacement,
          }
        },
      }
    },
  }
}
