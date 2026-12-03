import type { EventSourceFunc } from '@fullcalendar/core'
import dayjs from 'dayjs'
import { Solar } from 'lunar-typescript'

const FESTIVALS: Record<string, { code: string; title?: string }> = {
  元旦节: { code: 'new-year', title: '元旦' },
  除夕: { code: 'lunar-new-years-eve' },
  春节: { code: 'spring-festival' },
  元宵节: { code: 'lantern-festival' },
  龙头节: { code: 'dragon-head', title: '龙抬头' },
  情人节: { code: 'valentines' },
  妇女节: { code: 'womens-day' },
  植树节: { code: 'arbor-day' },
  清明节: { code: 'qingming' },
  劳动节: { code: 'labor-day' },
  青年节: { code: 'youth-day' },
  儿童节: { code: 'childrens-day' },
  端午节: { code: 'dragon-boat' },
  七夕节: { code: 'qixi' },
  教师节: { code: 'teachers-day' },
  中秋节: { code: 'mid-autumn' },
  重阳节: { code: 'double-ninth' },
  国庆节: { code: 'national-day' },
  万圣节前夜: { code: 'halloween', title: '万圣夜' },
  平安夜: { code: 'christmas-eve' },
  圣诞节: { code: 'christmas' },
  腊八节: { code: 'laba' },
}

export const calendarHolidays = (overriddenKeys: ReadonlySet<string>): EventSourceFunc => ({ start, end }, onSuccess) => {
  const events = []

  for (let day = dayjs(start); day.isBefore(end, 'day'); day = day.add(1, 'day')) {
    const solar = Solar.fromYmd(day.year(), day.month() + 1, day.date())
    const lunar = solar.getLunar()
    const festivals = [...solar.getFestivals(), ...lunar.getFestivals()]
    if (lunar.getJieQi() === '清明') festivals.push('清明节')

    const date = day.format('YYYY-MM-DD')
    for (const name of festivals) {
      const festival = FESTIVALS[name]
      if (!festival) continue
      const holidayKey = `${date}:${festival.code}`
      if (overriddenKeys.has(holidayKey)) continue
      events.push({
        id: `holiday:${holidayKey}`,
        title: festival.title ?? name,
        start: date,
        allDay: true,
        interactive: true,
        extendedProps: { isCalendarHoliday: true, holidayKey },
      })
    }
  }

  onSuccess(events)
}
