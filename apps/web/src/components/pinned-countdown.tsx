import { Timer } from 'lucide-react'
import { Link } from 'react-router-dom'
import { countdownDays, countdownLabel, useCountdowns, useCountdownToday } from '@/hooks/use-countdowns'

export function PinnedCountdown() {
  const { data } = useCountdowns()
  const today = useCountdownToday()
  const pinned = data?.find((countdown) => countdown.countdown === 'pinned')
  if (!pinned) return null

  const label = countdownLabel(countdownDays(pinned.startDate, today))
  return (
    <Link
      to={`/todos?date=${pinned.startDate}`}
      aria-label={`${pinned.content}，${label}，打开日历`}
      title={`${pinned.content} · ${label}`}
      className="flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-1.5 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Timer aria-hidden="true" className="size-3.5 text-muted-foreground" />
      <span className="hidden max-w-28 truncate sm:inline">{pinned.content}</span>
      <span className="whitespace-nowrap font-medium tabular-nums">{label}</span>
    </Link>
  )
}
