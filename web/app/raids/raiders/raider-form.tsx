'use client'

import { useActionState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatToken } from '@/lib/format'
import { CLASSES, EXPERIENCE, EXPERIENCE_LABELS, RAID_ROLE_LABELS, RAID_ROLES, REGIONS } from '@/lib/raids'

import { createRaider, type FormState } from '../actions'

const selectClass =
  'h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30'

const initialState: FormState = { status: 'idle' }

/** Add someone who is not on the roster, or not yet. */
export function RaiderForm() {
  const [state, formAction, pending] = useActionState(createRaider, initialState)

  const select = (name: string, label: string, options: { value: string; label: string }[]) => (
    <div className="space-y-2">
      <Label htmlFor={`raider-${name}`}>{label}</Label>
      <select id={`raider-${name}`} name={name} defaultValue="" className={selectClass}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <form action={formAction} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1 space-y-2">
          <Label htmlFor="raider-name">Name</Label>
          <Input id="raider-name" name="name" maxLength={64} required />
        </div>
        {select('class', 'Class', CLASSES.map((c) => ({ value: c, label: formatToken(c) })))}
        {select('region', 'From', REGIONS.map((r) => ({ value: r, label: r })))}
        {select('experience', 'Experience', EXPERIENCE.map((e) => ({ value: e, label: EXPERIENCE_LABELS[e] })))}
        {select('role', 'Usual role', RAID_ROLES.map((r) => ({ value: r, label: RAID_ROLE_LABELS[r] })))}
        <Button type="submit" disabled={pending}>
          {pending ? 'Adding…' : 'Add raider'}
        </Button>
      </div>
      {state.status !== 'idle' ? (
        <p
          className={`text-sm ${state.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
          aria-live="polite"
        >
          {state.message}
        </p>
      ) : null}
    </form>
  )
}
