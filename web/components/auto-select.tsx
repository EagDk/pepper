'use client'

import { useOptimistic, useState, useTransition } from 'react'

export interface Option {
  value: string
  label: string
  disabled?: boolean
}

/**
 * A select that saves as soon as it changes, through a server action. It shows the new value
 * while saving; if the action returns an error, it shows the error and falls back to what is
 * stored.
 */
export function AutoSelect({
  action,
  fields,
  name,
  value,
  options,
  label,
}: {
  action: (formData: FormData) => Promise<{ error?: string } | void>
  /** Hidden values sent with the change, such as ids. */
  fields: Record<string, string>
  name: string
  value: string
  options: Option[]
  label: string
}) {
  const [shown, setShown] = useOptimistic(value)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  return (
    <span className="inline-flex flex-col gap-0.5">
      <select
        value={shown}
        aria-label={label}
        aria-busy={pending}
        onChange={(event) => {
          const next = event.currentTarget.value
          const formData = new FormData()
          for (const [key, v] of Object.entries(fields)) formData.set(key, v)
          formData.set('field', name)
          formData.set(name, next)
          setError(null)
          startTransition(async () => {
            setShown(next)
            const result = await action(formData)
            if (result && result.error) setError(result.error)
          })
        }}
        className="h-7 rounded-md border border-input bg-transparent px-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-busy:opacity-60 dark:bg-input/30"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  )
}
