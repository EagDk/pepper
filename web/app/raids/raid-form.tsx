'use client'

import { useActionState, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { HOME_ZONE, INSTANCE_INFO, INSTANCES, RAID_SIZES, TIME_ZONES, type Instance } from '@/lib/raids'

import type { FormState } from './actions'

const selectClass =
  'h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30'

const initialState: FormState = { status: 'idle' }

/** Plan a raid, or change one (with `raid`). The time is read in the chosen zone. */
export function RaidForm({
  action,
  raid,
}: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>
  raid?: { id: string; instance: Instance; title: string; startsAt: string; size: number; note: string }
}) {
  const [state, formAction, pending] = useActionState(action, initialState)
  const [size, setSize] = useState<number>(raid?.size ?? INSTANCE_INFO.mc.size)

  return (
    <form action={formAction} className="space-y-3">
      {raid ? <input type="hidden" name="id" value={raid.id} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="instance">Raid</Label>
          <select
            id="instance"
            name="instance"
            defaultValue={raid?.instance ?? 'mc'}
            onChange={(e) => setSize(INSTANCE_INFO[e.currentTarget.value as Instance].size)}
            className={selectClass}
          >
            {INSTANCES.map((i) => (
              <option key={i} value={i}>
                {INSTANCE_INFO[i].name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="size">Size</Label>
          <select
            id="size"
            name="size"
            value={size}
            onChange={(e) => setSize(Number(e.currentTarget.value))}
            className={selectClass}
          >
            {RAID_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="startsAt">Starts</Label>
          <Input
            id="startsAt"
            name="startsAt"
            type="datetime-local"
            defaultValue={raid?.startsAt}
            required
            className="w-auto"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="zone">Time in</Label>
          <select id="zone" name="zone" defaultValue={HOME_ZONE} className={selectClass}>
            {TIME_ZONES.map((z) => (
              <option key={z.id} value={z.id}>
                {z.label}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-48 flex-1 space-y-2">
          <Label htmlFor="title">Title</Label>
          <Input id="title" name="title" maxLength={80} placeholder="Optional, e.g. Tuesday MC" defaultValue={raid?.title} />
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1 space-y-2">
          <Label htmlFor="note">Note</Label>
          <Input id="note" name="note" maxLength={500} placeholder="Optional" defaultValue={raid?.note} />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : raid ? 'Save changes' : 'Plan raid'}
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
