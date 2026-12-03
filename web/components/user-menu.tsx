import Link from 'next/link'

import { signOut } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { getUser } from '@/lib/dal'

export async function UserMenu() {
  const user = await getUser()

  if (!user) {
    return (
      <Link href="/login" className="text-sm font-medium underline-offset-4 hover:underline">
        Sign in
      </Link>
    )
  }

  return (
    <div className="flex items-center gap-4 text-sm">
      <Link href="/tokens" className="underline-offset-4 hover:underline">
        Sync tokens
      </Link>
      <span className="hidden text-muted-foreground sm:inline">{user.email}</span>
      <form action={signOut}>
        <Button type="submit" variant="outline" size="sm">
          Sign out
        </Button>
      </form>
    </div>
  )
}
