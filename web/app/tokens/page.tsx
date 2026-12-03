import Link from 'next/link'
import { Suspense } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { getUser } from '@/lib/dal'
import { formatDateTime } from '@/lib/format'
import { createClient } from '@/lib/supabase/server'

import { revokeToken } from './actions'
import { CreateTokenForm } from './create-token-form'

export default function TokensPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Sync tokens</h1>
        <p className="text-muted-foreground">
          The sync agent on your PC uses a token to upload snapshots for your account. Make one per
          PC, and revoke any you no longer use.
        </p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Loading tokens…</p>}>
        <Tokens />
      </Suspense>
    </div>
  )
}

async function Tokens() {
  const user = await getUser()
  if (!user) {
    return (
      <p>
        <Link href="/login" className="underline underline-offset-4">
          Sign in
        </Link>{' '}
        to manage your sync tokens.
      </p>
    )
  }

  const supabase = await createClient()
  const { data: tokens, error } = await supabase
    .from('wfs_ingest_tokens')
    .select('id, label, token_prefix, created_at, last_used_at, revoked_at')
    .order('created_at', { ascending: false })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>New token</CardTitle>
          <CardDescription>Name it after the PC it will run on.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateTokenForm />
        </CardContent>
      </Card>

      {error ? (
        <p className="text-destructive">Could not load your tokens: {error.message}</p>
      ) : tokens && tokens.length > 0 ? (
        <Card>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.map((token) => (
                  <TableRow key={token.id}>
                    <TableCell className="font-medium">{token.label}</TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {token.token_prefix}…
                    </TableCell>
                    <TableCell>{formatDateTime(token.created_at)}</TableCell>
                    <TableCell>
                      {token.last_used_at ? formatDateTime(token.last_used_at) : 'Never'}
                    </TableCell>
                    <TableCell className="text-right">
                      {token.revoked_at ? (
                        <Badge variant="secondary">Revoked</Badge>
                      ) : (
                        <form action={revokeToken}>
                          <input type="hidden" name="id" value={token.id} />
                          <Button type="submit" variant="destructive" size="sm">
                            Revoke
                          </Button>
                        </form>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
