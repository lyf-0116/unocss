import type { StringifiedUtil } from '../types'
import { LAYER_DEFAULT } from '../constants'

// The `@apply` transformer parses utilities with the `-` alias, so their selectors use
// `.\-` as a scope placeholder instead of the real class name. Its leading `.` makes the
// placeholder sort before the variant prefixes (`.dark $$ .\-` vs `.\-`), while the
// generator's real class names sort the other way (`.dark $$ .dark\:x` vs `.dark\:x`).
// Replacing it with an empty name restores the generator's selector ordering.
const scopePlaceholder = /\.\\-/g

function selectorOrderKey(selector: string | undefined) {
  return (selector ?? '').replace(scopePlaceholder, '')
}

type WriteableStringifiedUtil<Theme extends object = object> = {
  -readonly [K in keyof StringifiedUtil<Theme>]: StringifiedUtil<Theme>[K]
}

export interface SortAndMergeOptions {
  getParentOrder: (parent: string) => number | undefined
  leftToRight: boolean
  layer?: string
  /**
   * Emit the rules in the generator's final sheet order instead of its pre-`reverse()` sort
   * order. The generator sorts ascending and reverses each parent block, so the rule index
   * stays ascending while the selector/body ties come out reversed.
   */
  emissionOrder?: boolean
}

/**
 * Number of nested at-rules in a parent string.
 *
 * In `left-to-right` mode the at-rules are nested in the written order, so a parent with
 * more conditions wraps one with fewer of them and its block has to be emitted afterwards
 * for the cascade to stay in the authored order instead of relying on the parent name.
 */
export function getParentDepth(parent: string | undefined | null) {
  return parent ? parent.split(' $$ ').length : 0
}

/** Order of the at-rule blocks, matching the generator's parent sheet ordering. */
function compareRuleParents(
  a: string | undefined,
  b: string | undefined,
  getParentOrder: (parent: string) => number | undefined,
  leftToRight: boolean,
) {
  return (getParentOrder(a ?? '') ?? 0) - (getParentOrder(b ?? '') ?? 0)
    || (leftToRight ? getParentDepth(a) - getParentDepth(b) : 0)
    || (a || '').localeCompare(b || '')
    || 0
}

/**
 * Comparator shared by the generator and the `@apply` transformer so both emit rules in the
 * same order. The generator only compares utilities of a common parent, while the transformer
 * also has to order utilities whose parent at-rule differs, hence the parent comparison first.
 */
export function compareStringifiedUtils<Theme extends object = object>(
  a: StringifiedUtil<Theme>,
  b: StringifiedUtil<Theme>,
  getParentOrder: (parent: string) => number | undefined,
  leftToRight: boolean,
  emissionOrder = false,
) {
  // The generator reverses the sorted block before emitting it: the structural keys keep
  // their authored direction (index ascending, parent blocks ascending), while the
  // selector detail key is reversed. The body key is never reversed: utilities with the same
  // selector are merged into one rule and their declarations keep their authored order.
  return compareRuleParents(a[3], b[3], getParentOrder, leftToRight)
    || a[0] - b[0] // rule index
    || (a[4]?.sort || 0) - (b[4]?.sort || 0) // sort context
    || (emissionOrder ? -1 : 1) * (a[5]?.currentSelector ?? '').localeCompare(b[5]?.currentSelector ?? '') // shortcuts
    || (emissionOrder ? -1 : 1) * selectorOrderKey(a[1]).localeCompare(selectorOrderKey(b[1])) // selector
    || (a[2] || '').localeCompare(b[2] || '') // body
    || 0
}

function sortStringifiedUtils<Theme extends object = object>(
  items: readonly StringifiedUtil<Theme>[],
  getParentOrder: (parent: string) => number | undefined,
  leftToRight: boolean,
  emissionOrder = false,
) {
  return items.slice().sort((a, b) => compareStringifiedUtils(a, b, getParentOrder, leftToRight, emissionOrder))
}

/**
 * Sort and merge stringified utilities the same way the generator emits them, so the CSS
 * produced by `@apply` keeps the exact cascade of the CSS generated for the matching classes.
 *
 * Utilities sharing a selector, a parent and a layer describe the same rule once expanded, so
 * their bodies are concatenated instead of emitting the selector several times. The
 * `properties` layer is excluded: its custom property declarations have to be hoisted in
 * front of the rules that consume them, which is the caller's responsibility.
 */
export function sortAndMergeStringifiedUtils<Theme extends object = object>(
  items: readonly StringifiedUtil<Theme>[],
  options: SortAndMergeOptions,
): WriteableStringifiedUtil<Theme>[] {
  const {
    getParentOrder,
    leftToRight,
    layer = LAYER_DEFAULT,
    emissionOrder = false,
  } = options

  const sorted = sortStringifiedUtils(
    items.filter(item => (item[4]?.layer || LAYER_DEFAULT) === layer),
    getParentOrder,
    leftToRight,
    emissionOrder,
  )

  // The scope placeholder (`.\-` from `@apply`) and the parent are identical for every rule
  // produced by the same directive, so utilities sharing the key expand to the same selector.
  const merged: WriteableStringifiedUtil<Theme>[] = []
  const mergeIndex = new Map<string, WriteableStringifiedUtil<Theme>>()

  for (const item of sorted) {
    const key = `${item[1] ?? ''}\u0000${item[3] ?? ''}\u0000${item[4]?.layer ?? ''}`
    const existing = mergeIndex.get(key)
    if (existing) {
      existing[2] += item[2]
      continue
    }

    const clone: WriteableStringifiedUtil<Theme> = [...item]
    merged.push(clone)
    mergeIndex.set(key, clone)
  }

  return merged
}
