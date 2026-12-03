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
