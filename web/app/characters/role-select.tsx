'use client'

import { useTransition } from 'react'

import { CHARACTER_ROLE_LABELS, CHARACTER_ROLES, type CharacterRole } from '@/lib/wow'

import { setCharacterRole } from './actions'

/** Saves as soon as it changes. */
export function RoleSelect({ id, role, name }: { id: string; role: CharacterRole; name: string }) {
  const [pending, startTransition] = useTransition()

  return (
    <select
      defaultValue={role}
      disabled={pending}
      aria-label={`Role of ${name}`}
      onChange={(event) => {
        const formData = new FormData()
        formData.set('id', id)
        formData.set('role', event.currentTarget.value)
        startTransition(() => setCharacterRole(formData))
      }}
      className="h-7 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
    >
      {CHARACTER_ROLES.map((value) => (
        <option key={value} value={value}>
          {CHARACTER_ROLE_LABELS[value]}
        </option>
      ))}
    </select>
  )
}
