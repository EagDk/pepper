'use client'

import { useActionState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SPEC_LABELS, SPECS } from '@/lib/wow'

import { saveTarget, type TargetState } from './actions'

const initialState: TargetState = { status: 'idle' }

/** `items` are "Name (#id)" strings for the item field's suggestions. */
export function TargetForm({ items }: { items: string[] }) {
  const [state, formAction, pending] = useActionState(saveTarget, initialState)

  return (
    <div className="space-y-3">
      <form action={formAction} className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1 space-y-2">
          <Label htmlFor="item">Item</Label>
          <Input id="item" name="item" list="known-items" placeholder="Major Mana Potion, 13444, or a Wowhead link" required />
          <datalist id="known-items">
            {items.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </div>
        <div className="space-y-2">
          <Label htmlFor="spec">For</Label>
          <select
            id="spec"
            name="spec"
            defaultValue="both"
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            {SPECS.map((spec) => (
              <option key={spec} value={spec}>
                {SPEC_LABELS[spec]}
              </option>
            ))}
          </select>
        </div>
        <div className="w-24 space-y-2">
          <Label htmlFor="target">Keep</Label>
          <Input id="target" name="target" type="number" min={1} max={100000} required />
        </div>
        <div className="min-w-40 flex-1 space-y-2">
          <Label htmlFor="note">Note</Label>
          <Input id="note" name="note" maxLength={200} placeholder="Optional" />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save target'}
        </Button>
      </form>
      {state.status !== 'idle' ? (
        <p
          className={`text-sm ${state.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
          aria-live="polite"
        >
          {state.message}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Saving the same item and spec again changes its target.
      </p>
    </div>
  )
}
