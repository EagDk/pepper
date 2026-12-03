import type { Spec } from '@/lib/wow'

// Restock planning: what you want on hand per spec, against what all your characters hold.
// "Both" targets count whichever spec you look at; looking at all specs adds everything up,
// for stocking the bank alt for either.

export const VIEWS = ['all', 'moonkin', 'tank'] as const
export type View = (typeof VIEWS)[number]

export const VIEW_SPECS: Record<View, readonly Spec[]> = {
  all: ['moonkin', 'tank', 'both'],
  moonkin: ['moonkin', 'both'],
  tank: ['tank', 'both'],
}

export interface Target {
  id: string
  itemId: number
  spec: Spec
  target: number
  note: string | null
}

export interface Stock {
  total: number
  onMain: number
  onBankAlt: number
  onOthers: number
}

export interface PlanRow {
  itemId: number
  targets: Target[]
  need: number
  stock: Stock
  short: number
}

const NONE: Stock = { total: 0, onMain: 0, onBankAlt: 0, onOthers: 0 }

/** One row per item that has a target for this view, most short first. */
export function restockPlan(targets: Target[], stock: Map<number, Stock>, view: View): PlanRow[] {
  const specs = VIEW_SPECS[view]
  const byItem = new Map<number, Target[]>()
  for (const t of targets) {
    if (!specs.includes(t.spec)) continue
    byItem.set(t.itemId, [...(byItem.get(t.itemId) ?? []), t])
  }
  return [...byItem.entries()]
    .map(([itemId, itemTargets]) => {
      const need = itemTargets.reduce((sum, t) => sum + t.target, 0)
      const have = stock.get(itemId) ?? NONE
      return {
        itemId,
        targets: itemTargets.sort((a, b) => specs.indexOf(a.spec) - specs.indexOf(b.spec)),
        need,
        stock: have,
        short: Math.max(0, need - have.total),
      }
    })
    .sort((a, b) => b.short - a.short || a.itemId - b.itemId)
}
