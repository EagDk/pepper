// Where item links point: one constant, so it is one line to change.
//
// UNVERIFIED (2026-12-03). WoW: Forever runs vanilla content on a retail client, and no
// Forever-specific Wowhead database is known. Wowhead's Classic database matches vanilla item
// ids and stats best. Before relying on it, open a few links for items you hold and compare
// the tooltips with the game; if Forever changed an item, Classic will show the old one.
export const WOWHEAD_BASE = 'https://www.wowhead.com/classic'

export function wowheadItemUrl(itemId: number): string {
  return `${WOWHEAD_BASE}/item=${itemId}`
}
