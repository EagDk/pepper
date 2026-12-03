'use client'

import { useActionState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import { createToken, type CreateTokenState } from './actions'

const initialState: CreateTokenState = { status: 'idle' }

export function CreateTokenForm() {
  const [state, formAction, pending] = useActionState(createToken, initialState)

  return (
    <div className="space-y-4">
      <form action={formAction} className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="label">Name</Label>
          <Input id="label" name="label" placeholder="Gaming PC" maxLength={64} required />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Creating…' : 'Create token'}
        </Button>
      </form>

      {state.status === 'error' ? (
        <p className="text-sm text-destructive" aria-live="polite">
          {state.message}
        </p>
      ) : null}

      {state.status === 'created' ? (
        <div className="space-y-2 rounded-lg border bg-muted/40 p-4" aria-live="polite">
          <p className="text-sm">
            Token for <strong>{state.label}</strong>. Copy it now: it is shown only once. Put it in{' '}
            <code>sync-agent/.env</code> as <code>WFS_INGEST_TOKEN</code>.
          </p>
          <code className="block overflow-x-auto rounded bg-background p-2 font-mono text-sm select-all">
            {state.token}
          </code>
        </div>
      ) : null}
    </div>
  )
}
