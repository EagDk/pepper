import { ITEM_CLASS } from './wow'

// What kind of consumable an item is, for raid preparation: from the item class and subclass
// the game reports (GetItemInfo, saved by Pepper), with the name as the fallback where the game
// files an item under "Other" (Forever does that for some elixirs).

export const CONSUMABLE_KINDS = ['flask', 'elixir', 'potion', 'oil', 'food', 'scroll', 'bandage', 'other'] as const
export type ConsumableKind = (typeof CONSUMABLE_KINDS)[number]

export const CONSUMABLE_KIND_LABELS: Record<ConsumableKind, string> = {
  flask: 'Flasks',
  elixir: 'Elixirs',
  potion: 'Potions',
  oil: 'Oils and stones',
  food: 'Food and drink',
  scroll: 'Scrolls',
  bandage: 'Bandages',
  other: 'Other consumables',
}

/** The game's subclasses of consumables (item class 0). */
const BY_SUBCLASS: Partial<Record<number, ConsumableKind>> = {
  1: 'potion',
  2: 'elixir',
  3: 'flask',
  4: 'scroll',
  5: 'food',
  6: 'oil',
  7: 'bandage',
}

const BY_NAME: ReadonlyArray<readonly [RegExp, ConsumableKind]> = [
  [/\bflask\b/i, 'flask'],
  [/\belixir\b/i, 'elixir'],
  [/\bpotion\b/i, 'potion'],
  [/\boil\b|\bsharpening stone\b|\bweightstone\b/i, 'oil'],
]

/** Weapon oils and stones the game may file as trade goods. Not Fire Oil: that is a reagent. */
const TRADE_GOOD_ENHANCEMENT = /\b(wizard|mana) oil\b|\bsharpening stone\b|\bweightstone\b/i

export interface ItemClassInfo {
  name: string
  classId: number | null
  subclassId: number | null
}

/** The kind of consumable an item is, or null when it is no consumable (or unknown). */
export function consumableKind(item: ItemClassInfo | undefined): ConsumableKind | null {
  if (!item) return null
  if (item.classId === ITEM_CLASS.tradeGoods) return TRADE_GOOD_ENHANCEMENT.test(item.name) ? 'oil' : null
  if (item.classId !== ITEM_CLASS.consumable) return null
  const bySubclass = item.subclassId == null ? undefined : BY_SUBCLASS[item.subclassId]
  return bySubclass ?? BY_NAME.find(([pattern]) => pattern.test(item.name))?.[1] ?? 'other'
}

/** What the "On hand" list shows: consumables (default), one kind of them, trade goods, or all. */
export const ON_HAND_FILTERS = ['consumables', ...CONSUMABLE_KINDS, 'trade', 'all'] as const
export type OnHandFilter = (typeof ON_HAND_FILTERS)[number]

export const ON_HAND_FILTER_LABELS: Record<OnHandFilter, string> = {
  consumables: 'All consumables',
  ...CONSUMABLE_KIND_LABELS,
  other: 'Other',
  trade: 'Trade goods',
  all: 'Everything',
}

export function readOnHandFilter(value: string | string[] | undefined): OnHandFilter {
  return ON_HAND_FILTERS.find((f) => f === value) ?? 'consumables'
}

export function onHandMatches(filter: OnHandFilter, item: ItemClassInfo | undefined): boolean {
  if (filter === 'all') return true
  const kind = consumableKind(item)
  if (filter === 'consumables') return kind !== null
  if (filter === 'trade') return item?.classId === ITEM_CLASS.tradeGoods && kind === null
  return kind === filter
}
