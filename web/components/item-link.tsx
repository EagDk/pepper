import { qualityTextColor } from '@/lib/wow'
import { wowheadItemUrl } from '@/lib/wowhead'

/** An item's name in its quality colour, linking to Wowhead. Unknown items show their id. */
export function ItemLink({
  id,
  info,
}: {
  id: number
  info?: { name: string; quality: number | null }
}) {
  return (
    <a
      href={wowheadItemUrl(id)}
      target="_blank"
      rel="noreferrer"
      className={`font-medium underline-offset-4 hover:underline ${qualityTextColor(info?.quality)}`}
    >
      {info?.name ?? `Item ${id}`}
    </a>
  )
}
