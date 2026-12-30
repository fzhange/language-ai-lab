import { useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { Popover } from 'radix-ui'

import { Button } from './ui/button'
import { collectionWeeksInMonth, formatCollectionWeekRange, shiftCollectionMonth, type CollectionWeekPeriod } from '../lib/collection-weeks'

export type HighlightPeriodViewMode = 'week' | 'month' | 'year'

interface HighlightPeriodNavigationProps {
  viewMode: HighlightPeriodViewMode
  year: number
  month: number
  selectedWeekKey: string | null
  currentWeek: CollectionWeekPeriod
  counts: Map<string | null, number>
  onChangeMonth: (year: number, month: number) => void
  onSelectWeek: (key: string | null) => void
  onSelectView: (mode: HighlightPeriodViewMode) => void
}

export function HighlightPeriodNavigation({ viewMode, year, month, selectedWeekKey, currentWeek, counts, onChangeMonth, onSelectWeek, onSelectView }: HighlightPeriodNavigationProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerYear, setPickerYear] = useState(year)
  const weeks = collectionWeeksInMonth(year, month)

  function changeMonth(amount: number) {
    const next = shiftCollectionMonth(year, month, amount)
    onChangeMonth(next.year, next.month)
  }

  function chooseMonth(nextYear: number, nextMonth: number) {
    onChangeMonth(nextYear, nextMonth)
    setPickerOpen(false)
  }

  return (
    <section aria-label={viewMode === 'week' ? '高亮周分类' : viewMode === 'month' ? '高亮月分类' : '高亮年分类'} className="flex flex-wrap items-center gap-3 border-b pb-4">
      <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:gap-3">
      <div role="group" aria-label="查看范围" className="inline-flex shrink-0 rounded-lg border bg-secondary/50 p-1">
        {(['week', 'month', 'year'] as const).map((mode) => <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => onSelectView(mode)} className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${viewMode === mode ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{mode === 'week' ? '按周' : mode === 'month' ? '按月' : '按年'}</button>)}
      </div>
      {viewMode === 'year' ? <div className="flex shrink-0 items-center gap-1">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="上一年" disabled={year <= 1} onClick={() => onChangeMonth(year - 1, month)}><ChevronLeft /></Button>
        <span className="min-w-24 text-center text-sm font-semibold tabular-nums">{year} 年</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="下一年" disabled={year >= 9999} onClick={() => onChangeMonth(year + 1, month)}><ChevronRight /></Button>
      </div> : <div className="flex shrink-0 items-center gap-1">
        <Button type="button" variant="ghost" size="icon-sm" aria-label="上个月" disabled={year === 1 && month === 1} onClick={() => changeMonth(-1)}><ChevronLeft /></Button>
        <Popover.Root open={pickerOpen} onOpenChange={(open) => { setPickerOpen(open); if (open) setPickerYear(year) }}>
          <Popover.Trigger asChild>
            <button type="button" aria-label={`选择月份，当前 ${year} 年 ${month} 月`} className="flex h-9 min-w-32 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35">
              <CalendarDays className="size-4 text-muted-foreground" /><span>{year} 年 {month} 月</span><ChevronDown className="size-3.5 text-muted-foreground" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content role="dialog" aria-label="选择月份" align="start" sideOffset={8} collisionPadding={16} className="z-50 max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border bg-white p-3 text-slate-900 shadow-xl outline-none">
              <div className="flex items-center justify-between gap-2 border-b pb-3">
                <Button type="button" variant="ghost" size="icon-sm" aria-label="上一年" disabled={pickerYear <= 1} onClick={() => setPickerYear((current) => current - 1)}><ChevronLeft /></Button>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <span className="sr-only">年份</span>
                  <input type="number" aria-label="年份" min={1} max={9999} value={pickerYear} onChange={(event) => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= 9999) setPickerYear(value) }} className="h-8 w-20 rounded-md border bg-white px-2 text-center text-sm font-semibold tabular-nums outline-none focus:ring-2 focus:ring-primary/30" />年
                </label>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="下一年" disabled={pickerYear >= 9999} onClick={() => setPickerYear((current) => current + 1)}><ChevronRight /></Button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {Array.from({ length: 12 }, (_, index) => {
                  const value = index + 1
                  const selected = pickerYear === year && value === month
                  const current = pickerYear === currentWeek.year && value === currentWeek.month
                  return <button key={value} type="button" aria-pressed={selected} onClick={() => chooseMonth(pickerYear, value)} className={`relative h-9 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${selected ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-secondary'} ${current && !selected ? 'font-semibold text-primary' : ''}`}>
                    {value} 月{current && <span className={`absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full ${selected ? 'bg-primary-foreground' : 'bg-primary'}`} />}
                  </button>
                })}
              </div>
              <div className="mt-3 border-t pt-3"><Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => chooseMonth(currentWeek.year, currentWeek.month)}><CalendarDays />回到本月</Button></div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="下个月" disabled={year === 9999 && month === 12} onClick={() => changeMonth(1)}><ChevronRight /></Button>
      </div>}
      </div>
      {viewMode === 'week' && <>
      <div className="relative flex w-full min-w-0 basis-full sm:w-auto sm:flex-1 gap-2 overflow-x-auto pb-1 sm:min-w-0">
        {weeks.map((week) => {
          const selected = selectedWeekKey === week.key
          const count = counts.get(week.key) ?? 0
          return <button key={week.key} type="button" aria-pressed={selected} aria-label={`${week.key}，${formatCollectionWeekRange(week)}，${count} 条`} onClick={() => onSelectWeek(week.key)} className={`flex h-16 min-w-32 flex-1 flex-col justify-center rounded-md border px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${selected ? 'border-primary bg-accent text-primary' : 'bg-card text-foreground hover:border-primary/35 hover:bg-secondary/60'}`}>
            <span className="flex w-full items-center justify-between gap-2">
              <span className="text-sm font-semibold">W{week.index}</span>
              <span className={`inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${selected ? 'bg-primary text-primary-foreground' : count > 0 ? 'bg-foreground text-background' : 'bg-secondary text-muted-foreground'}`}>{count}<span className="sr-only"> 条</span></span>
            </span>
            <span className={`mt-1 text-xs tabular-nums ${selected ? 'text-primary/75' : 'text-muted-foreground'}`}>{formatCollectionWeekRange(week, true)}</span>
          </button>
        })}
      </div>
      {(counts.get(null) ?? 0) > 0 && <button type="button" aria-pressed={selectedWeekKey === null} onClick={() => onSelectWeek(null)} className={`flex h-16 shrink-0 items-center gap-2 rounded-md border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${selectedWeekKey === null ? 'border-primary bg-accent text-primary' : 'bg-card text-muted-foreground hover:border-primary/35 hover:bg-secondary/60'}`}>
        <Inbox className="size-4" /><span>未知日期</span><span>{counts.get(null)}</span>
      </button>}
      </>}
    </section>
  )
}
