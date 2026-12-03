import Link from 'next/link'

import { signOut } from '@/app/actions'
import { Button } from '@/components/ui/button'
import { getUser } from '@/lib/dal'

const LINKS = [
  { href: '/', label: 'Characters' },
  { href: '/stockpile', label: 'Stockpile' },
  { href: '/guild', label: 'Guild' },
  { href: '/raids', label: 'Raids' },
  { href: '/tokens', label: 'Sync tokens' },
] as const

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
      <nav className="flex items-center gap-3" aria-label="Main">
        {LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="underline-offset-4 hover:underline">
            {link.label}
          </Link>
        ))}
      </nav>
      <span className="hidden text-muted-foreground lg:inline">{user.email}</span>
      <form action={signOut}>
        <Button type="submit" variant="outline" size="sm">
          Sign out
        </Button>
      </form>
    </div>
  )
}
