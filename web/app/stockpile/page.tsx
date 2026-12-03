import Link from 'next/link'
import { Suspense } from 'react'

import { ItemLink } from '@/components/item-link'
import { SignInPrompt } from '@/components/sign-in-prompt'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { fetchAll, itemInfos, type ItemInfo } from '@/lib/data'
import { getUser } from '@/lib/dal'
import { formatCount } from '@/lib/format'
import { itemRef } from '@/lib/item-ref'
import { restockPlan, VIEWS, type Stock, type Target, type View } from '@/lib/restock'
import { createClient } from '@/lib/supabase/server'
import type { ViewRow } from '@/types/database.types'
import { ITEM_CLASS, SPEC_LABELS, SPECS, type Spec } from '@/lib/wow'

import { deleteTarget } from './actions'
import { TargetForm } from './target-form'

export default function StockpilePage({ searchParams }: PageProps<'/stockpile'>) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Stockpile</h1>
        <p className="text-muted-foreground">
          What your characters carry, bank and have in the mail, against what you want on hand for
          each spec.
        </p>
      </div>
      {/* The filters come from the URL, so this part renders per request. */}
      <Suspense fallback={<p className="text-muted-foreground">Loading the stockpile…</p>}>
        {searchParams.then((params) => (
          <Stockpile
            view={VIEWS.find((v) => v === params.spec) ?? 'all'}
            showAll={params.show === 'all'}
          />
        ))}
      </Suspense>
    </div>
  )
}

type StockRow = ViewRow<'wfs_stockpile'>

const href = (view: View, showAll: boolean) => {
  const query = new URLSearchParams()
  if (view !== 'all') query.set('spec', view)
  if (showAll) query.set('show', 'all')
  const text = query.toString()
  return text ? `/stockpile?${text}` : '/stockpile'
}

const VIEW_LABELS: Record<View, string> = { all: 'All specs', moonkin: 'Moonkin', tank: 'Tank' }

/** Consumables and trade goods (reagents, enchanting materials); unknown items too, to be safe. */
const isSupply = (info?: ItemInfo) =>
  !info || info.classId == null || info.classId === ITEM_CLASS.consumable || info.classId === ITEM_CLASS.tradeGoods

async function Stockpile({ view, showAll }: { view: View; showAll: boolean }) {
  const user = await getUser()
  if (!user) return <SignInPrompt what="your stockpile" />

  const supabase = await createClient()
  const [stockRows, targetRows, roles] = await Promise.all([
    fetchAll<StockRow>((from, to) => supabase.from('wfs_stockpile').select('*').order('item_id').range(from, to)),
    supabase.from('wfs_restock_targets').select('id, item_id, role, target, note').order('item_id'),
    supabase.from('wfs_characters').select('role'),
  ])
  if (stockRows.error || targetRows.error) {
    return (
      <p className="text-destructive">
        Could not load the stockpile: {stockRows.error ?? targetRows.error?.message}
      </p>
    )
  }

  const stock = new Map<number, Stock & { row: StockRow }>()
  for (const row of stockRows.data) {
    if (row.item_id == null) continue
    stock.set(row.item_id, {
      total: row.total ?? 0,
      onMain: row.on_main ?? 0,
      onBankAlt: row.on_bank_alt ?? 0,
      onOthers: row.on_others ?? 0,
      row,
    })
  }
  const targets: Target[] = (targetRows.data ?? []).map((t) => ({
    id: t.id,
    itemId: t.item_id,
    spec: (SPECS as readonly string[]).includes(t.role) ? (t.role as Spec) : 'both',
    target: t.target,
    note: t.note,
  }))
  const infos = await itemInfos(supabase, [...stock.keys(), ...targets.map((t) => t.itemId)])
  const nameOf = (id: number) => infos.get(id)?.name ?? `Item ${id}`

  const plan = restockPlan(targets, stock, view)
  const shortCount = plan.filter((r) => r.short > 0).length
  const hasRoles = (roles.data ?? []).some((c) => c.role === 'main' || c.role === 'bank_alt')

  const suggestions = [...stock.keys()]
    .filter((id) => infos.has(id) && isSupply(infos.get(id)))
    .map((id) => itemRef(nameOf(id), id))
    .sort((a, b) => a.localeCompare(b))

  const listed = [...stock.values()]
    .filter((s) => showAll || isSupply(infos.get(s.row.item_id!)))
    .sort((a, b) => nameOf(a.row.item_id!).localeCompare(nameOf(b.row.item_id!)))

  return (
    <div className="space-y-6">
      {!hasRoles && stock.size > 0 ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">
          Mark your main and your bank alt on the{' '}
          <Link href="/" className="underline underline-offset-4">
            characters page
          </Link>{' '}
          to split the counts by them.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Restock</CardTitle>
          <CardDescription>
            {plan.length === 0
              ? 'No targets yet for this view. Add one below.'
              : shortCount === 0
                ? `Everything is stocked for ${VIEW_LABELS[view].toLowerCase()}.`
                : `${shortCount} item${shortCount === 1 ? ' is' : 's are'} short for ${VIEW_LABELS[view].toLowerCase()}.`}{' '}
            &ldquo;Both&rdquo; targets count for either spec.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <nav className="flex flex-wrap gap-2 text-sm" aria-label="Spec">
            {VIEWS.map((v) => (
              <Link
                key={v}
                href={href(v, showAll)}
                aria-current={v === view ? 'page' : undefined}
                className={`rounded-md border px-2.5 py-1 ${v === view ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              >
                {VIEW_LABELS[v]}
              </Link>
            ))}
          </nav>

          {plan.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Targets</TableHead>
                  <TableHead className="text-right">Need</TableHead>
                  <TableHead className="text-right">On main</TableHead>
                  <TableHead className="text-right">On bank alt</TableHead>
                  <TableHead className="text-right">Elsewhere</TableHead>
                  <TableHead className="text-right">Short</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan.map((row) => (
                  <TableRow key={row.itemId}>
                    <TableCell>
                      <ItemLink id={row.itemId} info={infos.get(row.itemId)} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {row.targets.map((t) => (
                          <form key={t.id} action={deleteTarget} className="inline-flex">
                            <input type="hidden" name="id" value={t.id} />
                            <Badge variant="outline" title={t.note ?? undefined}>
                              {SPEC_LABELS[t.spec]} {t.target}
                              <button
                                type="submit"
                                className="ml-1 text-muted-foreground hover:text-destructive"
                                aria-label={`Remove the ${SPEC_LABELS[t.spec]} target for ${nameOf(row.itemId)}`}
                              >
                                ×
                              </button>
                            </Badge>
                          </form>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.need}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.stock.onMain)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.stock.onBankAlt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.stock.onOthers)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.short > 0 ? (
                        <span className="font-semibold text-destructive">{row.short}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}

          <TargetForm items={suggestions} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>On hand</CardTitle>
          <CardDescription>
            {showAll ? 'Everything' : 'Consumables and trade goods'} across your characters, not
            counting what they wear.{' '}
            <Link href={href(view, !showAll)} className="underline underline-offset-4">
              {showAll ? 'Show consumables and trade goods only' : 'Show everything'}
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {listed.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing here yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Main</TableHead>
                  <TableHead className="text-right">Bank alt</TableHead>
                  <TableHead className="text-right">Others</TableHead>
                  <TableHead className="text-right">Bags</TableHead>
                  <TableHead className="text-right">Bank</TableHead>
                  <TableHead className="text-right">Mail</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listed.map(({ row }) => (
                  <TableRow key={row.item_id}>
                    <TableCell>
                      <ItemLink id={row.item_id!} info={infos.get(row.item_id!)} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.on_main)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.on_bank_alt)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.on_others)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.in_bags)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.in_bank)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(row.in_mail)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatCount(row.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
