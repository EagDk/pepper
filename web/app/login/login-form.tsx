'use client'

import { useActionState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import { sendMagicLink, type MagicLinkState } from './actions'

const initialState: MagicLinkState = { status: 'idle' }

export function LoginForm() {
  const [state, formAction, pending] = useActionState(sendMagicLink, initialState)

  if (state.status === 'sent') {
    return (
      <p aria-live="polite">
        Check <strong>{state.email}</strong> for a sign-in link. Open it in this browser.
      </p>
    )
  }

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      {state.status === 'error' ? (
        <p className="text-sm text-destructive" aria-live="polite">
          {state.message}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {pending ? 'Sending…' : 'Email me a sign-in link'}
      </Button>
    </form>
  )
}
