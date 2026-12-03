import { describe, expect, it } from 'vitest'

import { restockPlan, type Stock, type Target } from './restock'

const target = (itemId: number, spec: Target['spec'], value: number): Target => ({
  id: `${itemId}-${spec}`,
  itemId,
  spec,
  target: value,
  note: null,
})
const stock = new Map<number, Stock>([
  [13444, { total: 25, onMain: 5, onBankAlt: 20, onOthers: 0 }],
  [13446, { total: 40, onMain: 0, onBankAlt: 40, onOthers: 0 }],
])
const targets = [
  target(13444, 'moonkin', 20), // Major Mana Potion
  target(13444, 'both', 10),
  target(13446, 'tank', 10), // Major Healing Potion
  target(20749, 'moonkin', 2), // Brilliant Wizard Oil, none held
]

describe('restockPlan', () => {
  it('adds up a spec and "both", against everything held', () => {
    const plan = restockPlan(targets, stock, 'moonkin')
    expect(plan.map((r) => [r.itemId, r.need, r.short])).toEqual([
      [13444, 30, 5],
      [20749, 2, 2],
    ])
  })

  it('leaves out the other spec', () => {
    expect(restockPlan(targets, stock, 'tank').map((r) => [r.itemId, r.need, r.short])).toEqual([
      [13444, 10, 0],
      [13446, 10, 0],
    ])
  })

  it('adds up everything for all specs, most short first', () => {
    const plan = restockPlan(targets, stock, 'all')
    expect(plan.map((r) => r.itemId)).toEqual([13444, 20749, 13446])
    expect(plan[0]!.targets.map((t) => t.spec)).toEqual(['moonkin', 'both'])
    expect(plan[1]!.stock).toEqual({ total: 0, onMain: 0, onBankAlt: 0, onOthers: 0 })
  })
})
