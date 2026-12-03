import { useQuery } from '@tanstack/react-query'
import { addDays, differenceInCalendarDays, parseISO, startOfDay } from 'date-fns'
import { useEffect, useState } from 'react'
import { todosApi } from '@/services/todos-api'
import { useAuthStore } from '@/store/auth-store'

export function useCountdowns() {
  const userId = useAuthStore((state) => state.user?.id)
  return useQuery({
    queryKey: ['todos', 'countdowns', userId],
    queryFn: todosApi.getCountdowns,
    enabled: Boolean(userId),
    staleTime: 30_000,
  })
}

export function useCountdownToday() {
  const [today, setToday] = useState(() => startOfDay(new Date()))

  useEffect(() => {
    let timer: number
    const refresh = () => {
      const now = new Date()
      const currentDay = startOfDay(now)
      setToday((previous) => +previous === +currentDay ? previous : currentDay)
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, +addDays(currentDay, 1) - +now)
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return today
}

export function countdownDays(date: string, today: Date) {
  return differenceInCalendarDays(parseISO(date), today)
}

export function countdownLabel(days: number) {
  if (days === 0) return '今天'
  return days > 0 ? `还有 ${days} 天` : `已过 ${-days} 天`
}
