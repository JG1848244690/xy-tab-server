import Calendar from '@/components/calendar'
import { isValid, parseISO } from 'date-fns'
import { useLocation } from 'react-router-dom'

export default function TodosPage() {
  const { key, search } = useLocation()
  const date = new URLSearchParams(search).get('date')
  const initialDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? parseISO(date) : undefined

  return (
    <div className="h-full w-full p-4">
      <Calendar key={key} initialDate={initialDate && isValid(initialDate) ? initialDate : undefined} />
    </div>
  )
}
