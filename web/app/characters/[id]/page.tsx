import Link from 'next/link'
import { Suspense } from 'react'
import { z } from 'zod'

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
import { formatDateTime, formatMoney, formatToken } from '@/lib/format'
import { readInfo, type Location } from '@/lib/ingest/schema'
import { createClient } from '@/lib/supabase/server'
import { canEnchant, classTextColor, SLOT_NAMES } from '@/lib/wow'

export default function CharacterPage({ params }: PageProps<'/characters/[id]'>) {
  return (
    <div className="space-y-6">
      <Link href="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← All characters
      </Link>
      {/* The id is only known per request, so the page streams in behind the static shell. */}
      <Suspense fallback={<p className="text-muted-foreground">Loading character…</p>}>
        {params.then(({ id }) => (
          <CharacterDetail id={id} />
        ))}
      </Suspense>
    </div>
  )
}

interface ItemRow {
  location: string
  item_id: number
  count: number
  enchant_id: number | null
  slot: number | null
  enchant_text: string | null
}

async function CharacterDetail({ id }: { id: string }) {
  const user = await getUser()
  if (!user) return <SignInPrompt what="this character" />

  const notFound = <p className="text-muted-foreground">There is no such character on your account.</p>
  if (!z.uuid().safeParse(id).success) return notFound

  const supabase = await createClient()
  const { data: character, error } = await supabase
    .from('wfs_characters')
    .select('id, name, world, region, info, info_captured_at')
    .eq('id', id)
    .maybeSingle()
  if (error) return <p className="text-destructive">Could not load the character: {error.message}</p>
  if (!character) return notFound

  const [sections, items] = await Promise.all([
    supabase.from('wfs_inventory_sections').select('location, captured_at, money').eq('character_id', id),
    fetchAll<ItemRow>((from, to) =>
      supabase
        .from('wfs_inventory_items')
        .select('location, item_id, count, enchant_id, slot, enchant_text')
        .eq('character_id', id)
        .order('id')
        .range(from, to),
    ),
  ])
  const infos = await itemInfos(
    supabase,
    items.data.map((i) => i.item_id),
  )
  const section = (location: Location) => sections.data?.find((s) => s.location === location)
  const at = (location: Location) => items.data.filter((i) => i.location === location)

  const info = readInfo(character.info)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className={`text-2xl font-semibold tracking-tight ${classTextColor(info.class)}`}>{character.name}</h1>
        <p className="text-muted-foreground">
          {[
            info.level ? `Level ${info.level}` : null,
            [info.race, info.class].filter(Boolean).map(formatToken).join(' ') || null,
            `${character.world}${character.region ? ` (${character.region})` : ''}`,
            info.guild ? `${info.guild}${info.guildRank ? ` (${info.guildRank})` : ''}` : null,
            info.money != null ? formatMoney(info.money) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="text-sm text-muted-foreground">
          {info.zone ? `In ${info.zone}, ` : ''}as of {formatDateTime(character.info_captured_at)}
        </p>
      </div>

      {items.error ? <p className="text-destructive">Could not load all items: {items.error}</p> : null}

      <Gear rows={at('equipped')} infos={infos} capturedAt={section('equipped')?.captured_at} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Inventory
          title="Bags"
          rows={at('bags')}
          infos={infos}
          capturedAt={section('bags')?.captured_at}
          missing="Not saved yet: log out or /reload once."
        />
        <Inventory
          title="Bank"
          rows={at('bank')}
          infos={infos}
          capturedAt={section('bank')?.captured_at}
          missing="Not seen yet: open the bank once in game."
        />
        <Inventory
          title="Mail"
          rows={at('mail')}
          infos={infos}
          capturedAt={section('mail')?.captured_at}
          money={section('mail')?.money}
          missing="Not seen yet: open a mailbox once in game."
        />
      </div>
    </div>
  )
}

function Gear({ rows, infos, capturedAt }: { rows: ItemRow[]; infos: Map<number, ItemInfo>; capturedAt?: string }) {
  if (!capturedAt) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Gear and enchants</CardTitle>
          <CardDescription>Not saved yet: log out or /reload once.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const bySlot = [...rows].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
  const enchantable = bySlot.filter((r) => r.slot != null && canEnchant(r.slot, infos.get(r.item_id)))
  const enchanted = enchantable.filter((r) => r.enchant_id != null)
  const missing = enchantable.length - enchanted.length

  return (
    <Card>
      <CardHeader>
        <CardTitle>Gear and enchants</CardTitle>
        <CardDescription>
          {enchantable.length > 0
            ? missing === 0
              ? `All ${enchantable.length} enchantable pieces are enchanted.`
              : `${missing} of ${enchantable.length} enchantable pieces have no enchant.`
            : 'Nothing enchantable is equipped.'}{' '}
          As of {formatDateTime(capturedAt)}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Slot</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Enchant</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bySlot.map((row) => {
              const slot = row.slot ?? 0
              return (
                <TableRow key={slot}>
                  <TableCell className="text-muted-foreground">{SLOT_NAMES[slot] ?? `Slot ${slot}`}</TableCell>
                  <TableCell>
                    <ItemLink id={row.item_id} info={infos.get(row.item_id)} />
                  </TableCell>
                  <TableCell>
                    {row.enchant_id != null ? (
                      (row.enchant_text ?? `Enchant ${row.enchant_id}`)
                    ) : canEnchant(slot, infos.get(row.item_id)) ? (
                      <Badge variant="destructive">No enchant</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function Inventory({
  title,
  rows,
  infos,
  capturedAt,
  money,
  missing,
}: {
  title: string
  rows: ItemRow[]
  infos: Map<number, ItemInfo>
  capturedAt?: string
  money?: number | null
  missing: string
}) {
  const sorted = [...rows].sort((a, b) =>
    (infos.get(a.item_id)?.name ?? '').localeCompare(infos.get(b.item_id)?.name ?? '') || a.item_id - b.item_id,
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {capturedAt ? (
            <>
              {rows.length === 0 ? 'Empty' : `${rows.length} kind${rows.length === 1 ? '' : 's'} of item`}
              {money ? `, ${formatMoney(money)}` : ''} · as of {formatDateTime(capturedAt)}
            </>
          ) : (
            missing
          )}
        </CardDescription>
      </CardHeader>
      {sorted.length > 0 ? (
        <CardContent>
          <Table>
            <TableBody>
              {sorted.map((row, index) => (
                <TableRow key={`${row.item_id}-${index}`}>
                  <TableCell>
                    <ItemLink id={row.item_id} info={infos.get(row.item_id)} />
                    {row.enchant_id != null ? <span className="text-xs text-muted-foreground"> · enchanted</span> : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.count}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      ) : null}
    </Card>
  )
}
