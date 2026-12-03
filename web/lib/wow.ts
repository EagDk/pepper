// Class colours as Tailwind classes. Written out in full so Tailwind finds them.
const CLASS_TEXT: Record<string, string> = {
  DRUID: 'text-[#FF7C0A]',
  HUNTER: 'text-[#AAD372]',
  MAGE: 'text-[#3FC7EB]',
  PALADIN: 'text-[#F48CBA]',
  PRIEST: 'text-foreground',
  ROGUE: 'text-[#C8A800] dark:text-[#FFF468]',
  SHAMAN: 'text-[#0070DD]',
  WARLOCK: 'text-[#8788EE]',
  WARRIOR: 'text-[#C69B6D]',
}

export function classTextColor(classFile: string | undefined): string {
  return (classFile && CLASS_TEXT[classFile]) || 'text-foreground'
}
