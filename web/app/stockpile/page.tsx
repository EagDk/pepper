import Link from 'next/link'
import { Fragment, Suspense } from 'react'

import { ItemLink } from '@/components/item-link'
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
import {
  CONSUMABLE_KIND_LABELS,
  CONSUMABLE_KINDS,
  consumableKind,
  ON_HAND_FILTER_LABELS,
  ON_HAND_FILTERS,
  onHandMatches,
  readOnHandFilter,
  type OnHandFilter,
} from '@/lib/consumables'
import { fetchAll, itemInfos, type ItemInfo } from '@/lib/data'
import { requireUser } from '@/lib/dal'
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
          <Stockpile view={VIEWS.find((v) => v === params.spec) ?? 'all'} show={readOnHandFilter(params.show)} />
        ))}
      </Suspense>
    </div>
  )
}

type StockRow = ViewRow<'wfs_stockpile'>

const href = (view: View, show: OnHandFilter) => {
  const query = new URLSearchParams()
  if (view !== 'all') query.set('spec', view)
  if (show !== 'consumables') query.set('show', show)
  const text = query.toString()
  return text ? `/stockpile?${text}` : '/stockpile'
}

const VIEW_LABELS: Record<View, string> = { all: 'All specs', moonkin: 'Moonkin', tank: 'Tank' }

/** Consumables and trade goods (reagents, enchanting materials); unknown items too, to be safe. */
const isSupply = (info?: ItemInfo) =>
  !info || info.classId == null || info.classId === ITEM_CLASS.consumable || info.classId === ITEM_CLASS.tradeGoods

async function Stockpile({ view, show }: { view: View; show: OnHandFilter }) {
  await requireUser()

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

  const byName = [...stock.values()].sort((a, b) => nameOf(a.row.item_id!).localeCompare(nameOf(b.row.item_id!)))
  const counts = Object.fromEntries(
    ON_HAND_FILTERS.map((f) => [f, byName.filter((s) => onHandMatches(f, infos.get(s.row.item_id!))).length]),
  ) as Record<OnHandFilter, number>
  const listed = byName.filter((s) => onHandMatches(show, infos.get(s.row.item_id!)))
  // All consumables: grouped by kind, flasks first. One kind, trade goods or everything: by name.
  const groups =
    show === 'consumables'
      ? CONSUMABLE_KINDS.map((kind) => ({
          label: CONSUMABLE_KIND_LABELS[kind],
          rows: listed.filter((s) => consumableKind(infos.get(s.row.item_id!)) === kind),
        })).filter((g) => g.rows.length > 0)
      : [{ label: null, rows: listed }]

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

      <div className="grid items-start gap-6 xl:grid-cols-2">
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
                  href={href(v, show)}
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
                    <TableHead className="text-right">Main</TableHead>
                    <TableHead className="text-right">Bank alt</TableHead>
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
              {show === 'other' ? CONSUMABLE_KIND_LABELS.other : ON_HAND_FILTER_LABELS[show]} across your characters, not
              counting what they wear. Hover a total for bags, bank and mail.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <nav className="flex flex-wrap gap-1.5 text-sm" aria-label="Show">
              {ON_HAND_FILTERS.map((f) => (
                <Link
                  key={f}
                  href={href(view, f)}
                  aria-current={f === show ? 'page' : undefined}
                  className={`rounded-md border px-2 py-0.5 ${
                    f === show ? 'bg-primary text-primary-foreground' : counts[f] === 0 ? 'text-muted-foreground hover:bg-muted' : 'hover:bg-muted'
                  }`}
                >
                  {ON_HAND_FILTER_LABELS[f]} <span className="tabular-nums opacity-70">{counts[f]}</span>
                </Link>
              ))}
            </nav>
            {listed.length === 0 ? (
              <p className="text-sm text-muted-foreground">None on hand.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Main</TableHead>
                    <TableHead className="text-right">Bank alt</TableHead>
                    <TableHead className="text-right">Others</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((group) => (
                    <Fragment key={group.label ?? 'all'}>
                      {group.label ? (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={5} className="pt-4 text-xs font-medium text-muted-foreground uppercase">
                            {group.label}
                          </TableCell>
                        </TableRow>
                      ) : null}
                      {group.rows.map(({ row }) => (
                        <TableRow key={row.item_id}>
                          <TableCell>
                            <ItemLink id={row.item_id!} info={infos.get(row.item_id!)} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(row.on_main)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(row.on_bank_alt)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatCount(row.on_others)}</TableCell>
                          <TableCell
                            className="text-right font-medium tabular-nums"
                            title={`Bags ${formatCount(row.in_bags)} · bank ${formatCount(row.in_bank)} · mail ${formatCount(row.in_mail)}`}
                          >
                            {formatCount(row.total)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
