// Game knowledge the pages need: class and quality colours, slot names, and which slots take
// an enchant. WoW: Forever runs vanilla content, so these follow vanilla (1.12) rules.

// Class colours as Tailwind classes. Written out in full so Tailwind finds them.
const CLASS_TEXT: Record<string, string> = {
  DRUID: 'text-[#FF7C0A]',
  HUNTER: 'text-[#AAD372]',
  MAGE: 'text-[#3FC7EB]',
  PALADIN: 'text-[#F48CBA]',
  PRIEST: 'text-foreground',
  ROGUE: 'text-[#C8A800] dark:text-[#FFF468]',
  SHAMAN: 'text-[#0070DD]',
  WARLOCK: 'text-[#8788EE]',
  WARRIOR: 'text-[#C69B6D]',
}

export function classTextColor(classFile: string | null | undefined): string {
  return (classFile && CLASS_TEXT[classFile]) || 'text-foreground'
}

// Item quality colours (0 Poor … 7 Heirloom), darkened where the game's colour is unreadable
// on a light background.
const QUALITY_TEXT: Record<number, string> = {
  0: 'text-[#9D9D9D]',
  1: 'text-foreground',
  2: 'text-[#1A9E00] dark:text-[#1EFF00]',
  3: 'text-[#0070DD]',
  4: 'text-[#A335EE]',
  5: 'text-[#FF8000]',
  6: 'text-[#B8A060] dark:text-[#E6CC80]',
  7: 'text-[#00A3CC] dark:text-[#00CCFF]',
}

export function qualityTextColor(quality: number | null | undefined): string {
  return (quality != null && QUALITY_TEXT[quality]) || 'text-foreground'
}

/** Inventory slots, as GetInventoryItemLink numbers them. */
export const SLOT_NAMES: Record<number, string> = {
  1: 'Head',
  2: 'Neck',
  3: 'Shoulder',
  4: 'Shirt',
  5: 'Chest',
  6: 'Waist',
  7: 'Legs',
  8: 'Feet',
  9: 'Wrist',
  10: 'Hands',
  11: 'Finger',
  12: 'Finger',
  13: 'Trinket',
  14: 'Trinket',
  15: 'Back',
  16: 'Main hand',
  17: 'Off hand',
  18: 'Ranged',
  19: 'Tabard',
}

/**
 * Slots an enchant (or a head/leg libram, or a shoulder inscription) can go on. Ranged takes
 * only hunter scopes, so it is left out.
 */
export const ENCHANTABLE_SLOTS = [1, 3, 5, 7, 8, 9, 10, 15, 16, 17] as const

/** Item classes, as GetItemInfo's classID gives them. */
export const ITEM_CLASS = { consumable: 0, weapon: 2, armor: 4, tradeGoods: 7, recipe: 9 } as const
const ARMOR_SHIELD = 6

/**
 * Whether the item in a slot can take an enchant. The off hand only can for a shield or a
 * weapon, not a held-in-off-hand item; unknown items there count as enchantable.
 */
export function canEnchant(slot: number, item?: { classId: number | null; subclassId: number | null }): boolean {
  if (!(ENCHANTABLE_SLOTS as readonly number[]).includes(slot)) return false
  if (slot !== 17 || !item || item.classId == null) return true
  return item.classId === ITEM_CLASS.weapon || (item.classId === ITEM_CLASS.armor && item.subclassId === ARMOR_SHIELD)
}

export const CHARACTER_ROLES = ['main', 'bank_alt', 'other'] as const
export type CharacterRole = (typeof CHARACTER_ROLES)[number]
export const CHARACTER_ROLE_LABELS: Record<CharacterRole, string> = {
  main: 'Main',
  bank_alt: 'Bank alt',
  other: 'Other',
}

/** The specs a restock target is for. "both" is needed whichever spec is played. */
export const SPECS = ['moonkin', 'tank', 'both'] as const
export type Spec = (typeof SPECS)[number]
export const SPEC_LABELS: Record<Spec, string> = { moonkin: 'Moonkin', tank: 'Tank', both: 'Both' }
