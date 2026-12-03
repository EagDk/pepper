import {
  ingestPayloadSchema,
  ingestResultSchema,
  MAX_BODY_BYTES,
  musterResultSchema,
  type IngestResponse,
  type IngestResult,
} from '@/lib/ingest/schema'
import { bearerToken, hashToken, isWellFormedToken } from '@/lib/ingest/token'
import { createServiceClient } from '@/lib/supabase/service'

// POST /api/ingest — the sync agent's only endpoint.
//
// Auth is an ingest token (Authorization: Bearer wfs_…), not a session: the agent runs
// outside the browser. The token resolves to a user with the service-role client; then
// wfs_ingest() stores the payload for that user, in one transaction.
//
// Idempotent: every section, roster and info block carries its capture time, and the database
// replaces a stored one only with a newer one. Re-sending an unchanged SavedVariables file
// stores nothing, and an older file never overwrites a newer one.
//
// Guild-Muster profiles (`musters`) come from another file, so the agent sends them on their
// own; wfs_ingest_muster() stores them. The reply always counts them, which is how an agent
// knows this website stores them at all.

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

  const { musters = [], ...game } = parsed.data
  let result: IngestResult = { characters: 0, sections: { stored: 0, unchanged: 0 }, rosters: { stored: 0, unchanged: 0 }, items: 0 }
  if (game.characters.length + game.guilds.length + game.items.length > 0) {
    const { data: stored, error: ingestError } = await supabase.rpc('wfs_ingest', {
      p_user_id: tokenRow.user_id,
      p_payload: game,
    })
    if (ingestError) {
      console.error('[ingest] wfs_ingest failed', ingestError.message)
      return reply(500, { error: 'Could not store the upload.' })
    }
    const checked = ingestResultSchema.safeParse(stored)
    if (!checked.success) {
      console.error('[ingest] wfs_ingest returned an unexpected shape')
      return reply(500, { error: 'Could not store the upload.' })
    }
    result = checked.data
  }

  let musterResult = { stored: 0, unchanged: 0 }
  if (musters.length > 0) {
    const { data: stored, error: musterError } = await supabase.rpc('wfs_ingest_muster', {
      p_user_id: tokenRow.user_id,
      p_musters: musters,
    })
    if (musterError) {
      console.error('[ingest] wfs_ingest_muster failed', musterError.message)
      return reply(500, { error: 'Could not store the Guild-Muster profiles.' })
    }
    const checked = musterResultSchema.safeParse(stored)
    if (!checked.success) {
      console.error('[ingest] wfs_ingest_muster returned an unexpected shape')
      return reply(500, { error: 'Could not store the Guild-Muster profiles.' })
    }
    musterResult = checked.data
  }

  const { error: touchError } = await supabase
    .from('wfs_ingest_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenRow.id)
  if (touchError) console.error('[ingest] could not update last_used_at', touchError.message)

  const response: IngestResponse = { ...result, musters: musterResult }
  return reply(200, response)
}
