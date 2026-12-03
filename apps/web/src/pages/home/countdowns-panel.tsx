import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pin, PinOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { countdownDays, countdownLabel, useCountdowns, useCountdownToday } from '@/hooks/use-countdowns'
import { todosApi, type Countdown } from '@/services/todos-api'

export function CountdownsPanel() {
  const { data, isPending, isError, refetch } = useCountdowns()
  const today = useCountdownToday()
  const queryClient = useQueryClient()
  const pin = useMutation({
    mutationFn: (item: Countdown) => todosApi.update(item.id, {
      countdown: item.countdown === 'pinned' ? 'countdown' : 'pinned',
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['todos'] }),
  })
  const countdowns = data?.map((item) => ({ ...item, days: countdownDays(item.startDate, today) }))
    .sort((a, b) => {
      if (a.days < 0 && b.days < 0) return b.days - a.days
      if (a.days < 0) return 1
      if (b.days < 0) return -1
      return a.days - b.days
    })

  return (
    <section aria-labelledby="countdowns-heading">
      <div className="flex items-baseline justify-between border-b border-foreground/70 pb-2">
        <h2 id="countdowns-heading" className="text-[15px] font-medium">倒数日</h2>
        <Link to="/todos" className="text-xs text-muted-foreground hover:text-primary">打开待办日历 →</Link>
      </div>
      {countdowns?.length ? (
        <ol>
          {countdowns.map((item) => {
            const pinned = item.countdown === 'pinned'
            const action = pinned ? '从顶部栏移除' : '置顶到顶部栏'
            return (
              <li key={item.id} className="flex items-center gap-3 border-b border-border py-2 sm:gap-4">
                <Link to={`/todos?date=${item.startDate}`} className="min-w-0 flex-1 rounded-sm py-1 hover:text-primary">
                  <span className="block truncate text-sm font-medium" title={item.content}>{item.content}</span>
                  <time dateTime={item.startDate} className="text-xs text-muted-foreground tabular-nums">{item.startDate}</time>
                </Link>
                <span className={`shrink-0 text-sm font-medium tabular-nums ${item.days < 0 ? 'text-muted-foreground' : ''}`}>
                  {countdownLabel(item.days)}
                </span>
                <Button variant={pinned ? 'secondary' : 'ghost'} size="icon" type="button"
                  className="shrink-0" title={action} aria-label={`${action}：${item.content}`} disabled={pin.isPending}
                  onClick={() => pin.mutate(item)}>
                  {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                </Button>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="py-4 text-sm text-muted-foreground">
          {isPending ? '正在加载倒数日…' : isError ? (
            <>倒数日加载失败。<button type="button" className="underline" onClick={() => void refetch()}>重试</button></>
          ) : '在待办日历选一天，新建时开启「设为倒数日」。'}
        </p>
      )}
      {pin.isError && <p role="alert" className="mt-2 text-sm text-destructive">置顶设置保存失败，请重试。</p>}
    </section>
  )
}
