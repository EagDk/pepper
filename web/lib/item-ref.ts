// The restock form's item field takes a pick from the list, an item id, or a Wowhead link.

const MAX_ID = 2_147_483_647

/** How a known item appears in the list: "Major Mana Potion (#13444)". */
export const itemRef = (name: string, id: number) => `${name} (#${id})`

/** The item id in "Major Mana Potion (#13444)", "#13444", "13444" or a Wowhead item link. */
export function parseItemRef(value: string): number | null {
  const text = value.trim()
  const match = /\(#(\d+)\)$/.exec(text) ?? /^#?(\d+)$/.exec(text) ?? /[?/]item=(\d+)/.exec(text)
  const id = Number(match?.[1])
  return Number.isInteger(id) && id > 0 && id <= MAX_ID ? id : null
}
