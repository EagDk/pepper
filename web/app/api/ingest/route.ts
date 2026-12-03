import { ingestPayloadSchema, MAX_BODY_BYTES, toSnapshotRows } from '@/lib/ingest/schema'
import { bearerToken, hashToken, isWellFormedToken } from '@/lib/ingest/token'
import { createServiceClient } from '@/lib/supabase/service'

// POST /api/ingest — the sync agent's only endpoint.
//
// Auth is an ingest token (Authorization: Bearer wfs_…), not a session: the agent runs
// outside the browser. The token resolves to a user with the service-role client, and every
// row written carries that user's id.
//
// Idempotent: a snapshot is unique on (user, realm, name, captured_at), and duplicates are
// skipped, so re-sending an unchanged SavedVariables file stores nothing new.

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const token = bearerToken(request.headers.get('authorization'))
  if (!token || !isWellFormedToken(token)) {
    return reply(401, { error: 'An ingest token is required: Authorization: Bearer wfs_…' })
  }

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) {
    return reply(413, { error: `The body is over ${MAX_BODY_BYTES} bytes.` })
  }

  const supabase = createServiceClient()

  const { data: tokenRow, error: tokenError } = await supabase
    .from('wfs_ingest_tokens')
    .select('id, user_id')
    .eq('token_hash', hashToken(token))
    .is('revoked_at', null)
    .maybeSingle()
  if (tokenError) {
    console.error('[ingest] token lookup failed', tokenError.message)
    return reply(500, { error: 'Could not check the token.' })
  }
  if (!tokenRow) {
    return reply(401, { error: 'This ingest token is unknown or has been revoked.' })
  }

  const raw = await request.text()
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return reply(413, { error: `The body is over ${MAX_BODY_BYTES} bytes.` })
  }

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(400, { error: 'The body is not JSON.' })
  }

  const parsed = ingestPayloadSchema.safeParse(body)
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 10).map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }))
    return reply(400, { error: 'The payload does not match the ingest contract.', issues })
  }

  const rows = toSnapshotRows(tokenRow.user_id, parsed.data.snapshots)
  let stored = 0
  if (rows.length > 0) {
    const { data: inserted, error: insertError } = await supabase
      .from('wfs_snapshots')
      .upsert(rows, { onConflict: 'user_id,realm,name,captured_at', ignoreDuplicates: true })
      .select('id')
    if (insertError) {
      console.error('[ingest] insert failed', insertError.message)
      return reply(500, { error: 'Could not store the snapshots.' })
    }
    stored = inserted?.length ?? 0
  }

  const { error: touchError } = await supabase
    .from('wfs_ingest_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenRow.id)
  if (touchError) console.error('[ingest] could not update last_used_at', touchError.message)

  return reply(200, {
    received: parsed.data.snapshots.length,
    stored,
    duplicates: parsed.data.snapshots.length - stored,
  })
}
