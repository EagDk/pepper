import Link from 'next/link'

import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function SignInPrompt({ what }: { what: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in to see {what}</CardTitle>
        <CardDescription>
          <Link href="/login" className="underline underline-offset-4">
            Sign in with your email
          </Link>
          , then create a sync token for the agent on your PC.
        </CardDescription>
      </CardHeader>
    </Card>
  )
}
