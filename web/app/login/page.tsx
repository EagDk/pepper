import { Suspense } from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { LoginForm } from './login-form'

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>
          We email you a link. There is no password. A new email address gets a new account.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Suspense fallback={null}>
          <LinkError searchParams={searchParams} />
        </Suspense>
        <LoginForm />
      </CardContent>
    </Card>
  )
}

async function LinkError({ searchParams }: Pick<PageProps<'/login'>, 'searchParams'>) {
  const { error } = await searchParams
  if (error !== 'link') return null
  return (
    <p className="text-sm text-destructive">
      That sign-in link didn&apos;t work. It may have expired or been opened in another browser.
      Ask for a new one.
    </p>
  )
}
