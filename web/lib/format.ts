const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Copenhagen',
})

/** An ISO timestamp as Copenhagen time, e.g. "3 Dec 2026, 10:14". */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : dateTime.format(date)
}

/** Copper as WoW shows it: "12g 3s 40c". */
export function formatMoney(copper: number | null | undefined): string {
  if (copper == null || !Number.isFinite(copper) || copper < 0) return '—'
  const gold = Math.floor(copper / 10000)
  const silver = Math.floor((copper % 10000) / 100)
  const rest = Math.floor(copper % 100)
  const parts: string[] = []
  if (gold) parts.push(`${gold.toLocaleString('en-GB')}g`)
  if (gold || silver) parts.push(`${silver}s`)
  parts.push(`${rest}c`)
  return parts.join(' ')
}

/** "DEMONHUNTER" → "Demonhunter", "NightElf" → "Night Elf". */
export function formatToken(value: string | null | undefined): string {
  if (!value) return '—'
  if (value === value.toUpperCase()) return value.charAt(0) + value.slice(1).toLowerCase()
  return value.replace(/([a-z])([A-Z])/g, '$1 $2')
}

/** Hours since a guild member was last online, as the roster shows it: "3 h", "2 d", "4 mo". */
export function formatHoursAgo(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—'
  if (hours < 1) return 'within the hour'
  if (hours < 24) return `${Math.floor(hours)} h ago`
  if (hours < 24 * 30) return `${Math.floor(hours / 24)} d ago`
  if (hours < 24 * 365) return `${Math.floor(hours / (24 * 30))} mo ago`
  return `${Math.floor(hours / (24 * 365))} y ago`
}

/** A count with thousands separators, or a dash for nothing. */
export function formatCount(value: number | null | undefined): string {
  return value ? value.toLocaleString('en-GB') : '—'
}
