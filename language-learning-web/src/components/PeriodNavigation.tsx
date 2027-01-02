import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { DropdownMenu, Popover } from 'radix-ui'

import { Button } from './ui/button'
import { collectionWeeksInMonth, formatCollectionWeekRange, shiftCollectionMonth, type CollectionWeekPeriod } from '../lib/collection-weeks'

export type PeriodViewMode = 'week' | 'month' | 'year'

interface PeriodNavigationProps {
  children?: ReactNode
  action?: ReactNode
  label: string
  countUnit: '条' | '篇'
  unassignedLabel: string
  viewMode: PeriodViewMode
  year: number
  month: number
  selectedWeekKey: string | null
  currentWeek: CollectionWeekPeriod
  counts: Map<string | null, number>
  onReturnToCurrent: () => void
  onChangeMonth: (year: number, month: number) => void
  onSelectWeek: (key: string | null) => void
  onSelectView: (mode: PeriodViewMode) => void
}

export function PeriodNavigation({ children, action, label, countUnit, unassignedLabel, viewMode, year, month, selectedWeekKey, currentWeek, counts, onReturnToCurrent, onChangeMonth, onSelectWeek, onSelectView }: PeriodNavigationProps) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerYear, setPickerYear] = useState(year)
  const weekList = useRef<HTMLDivElement>(null)
  const weeks = collectionWeeksInMonth(year, month)

  useEffect(() => {
    const selected = weekList.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (selected && weekList.current) weekList.current.scrollLeft = selected.offsetLeft
  }, [selectedWeekKey, viewMode])

  function changeMonth(amount: number) {
    const next = shiftCollectionMonth(year, month, amount)
    onChangeMonth(next.year, next.month)
  }

  function chooseMonth(nextYear: number, nextMonth: number) {
    onChangeMonth(nextYear, nextMonth)
    setPickerOpen(false)
  }

  return (
    <section aria-label={label} className="@container space-y-2 rounded-xl border border-b bg-card p-2 shadow-sm sm:p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2 @3xl:gap-3">
        {children && <div className="w-full min-w-0 @3xl:mr-auto @3xl:w-auto">{children}</div>}
        {viewMode === 'year' ? <div className="flex min-w-0 flex-1 items-center justify-between gap-0.5 rounded-lg border bg-background/60 p-0.5 @3xl:flex-none">
          <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="上一年" disabled={year <= 1} onClick={() => onChangeMonth(year - 1, month)}><ChevronLeft /></Button>
          <span className="text-center text-sm font-semibold tabular-nums @3xl:min-w-24">{year} 年</span>
          <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="下一年" disabled={year >= 9999} onClick={() => onChangeMonth(year + 1, month)}><ChevronRight /></Button>
        </div> : <div className="flex min-w-0 flex-1 items-center justify-between gap-0.5 rounded-lg border bg-background/60 p-0.5 @3xl:flex-none">
          <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="上个月" disabled={year === 1 && month === 1} onClick={() => changeMonth(-1)}><ChevronLeft /></Button>
          <Popover.Root open={pickerOpen} onOpenChange={(open) => { setPickerOpen(open); if (open) setPickerYear(year) }}>
            <Popover.Trigger asChild>
              <button type="button" aria-label={`选择月份，当前 ${year} 年 ${month} 月`} className="flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-md px-1 text-sm font-semibold whitespace-nowrap hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 @3xl:h-9 @3xl:px-2">
                <CalendarDays className="hidden size-4 text-muted-foreground @3xl:block" /><span className="@3xl:hidden">{year} / {month}</span><span className="hidden @3xl:inline">{year} 年 {month} 月</span><ChevronDown className="size-3.5 text-muted-foreground" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content role="dialog" aria-label="选择月份" align="start" sideOffset={8} collisionPadding={16} className="z-50 max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border bg-white p-3 text-slate-900 shadow-xl outline-none">
                <div className="flex items-center justify-between gap-2 border-b pb-3">
                  <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="上一年" disabled={pickerYear <= 1} onClick={() => setPickerYear((current) => current - 1)}><ChevronLeft /></Button>
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <span className="sr-only">年份</span>
                    <input type="number" aria-label="年份" min={1} max={9999} value={pickerYear} onChange={(event) => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= 9999) setPickerYear(value) }} className="h-8 w-20 rounded-md border bg-white px-2 text-center text-sm font-semibold tabular-nums outline-none focus:ring-2 focus:ring-primary/30" />年
                  </label>
                  <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="下一年" disabled={pickerYear >= 9999} onClick={() => setPickerYear((current) => current + 1)}><ChevronRight /></Button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, index) => {
                    const value = index + 1
                    const selected = pickerYear === year && value === month
                    const current = pickerYear === currentWeek.year && value === currentWeek.month
                    return <button key={value} type="button" aria-pressed={selected} onClick={() => chooseMonth(pickerYear, value)} className={`relative h-11 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${selected ? 'bg-primary font-semibold text-primary-foreground' : 'hover:bg-secondary'} ${current && !selected ? 'font-semibold text-primary' : ''}`}>
                      {value} 月{current && <span className={`absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full ${selected ? 'bg-primary-foreground' : 'bg-primary'}`} />}
                    </button>
                  })}
                </div>
                <div className="mt-3 border-t pt-3"><Button type="button" variant="ghost" size="sm" className="h-11 w-full" onClick={() => { onReturnToCurrent(); setPickerOpen(false) }}><CalendarDays />回到本月</Button></div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Button type="button" variant="ghost" size="icon-sm" className="size-11 @3xl:size-9" aria-label="下个月" disabled={year === 9999 && month === 12} onClick={() => changeMonth(1)}><ChevronRight /></Button>
        </div>}
        <div className="@3xl:hidden">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild><Button type="button" variant="secondary" className="h-11 gap-1 rounded-lg px-2 text-sm" aria-label={`查看范围，当前${viewMode === 'week' ? '按周' : viewMode === 'month' ? '按月' : '按年'}`}>{viewMode === 'week' ? '按周' : viewMode === 'month' ? '按月' : '按年'}<ChevronDown className="size-3" /></Button></DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12} className="z-50 min-w-32 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
                <DropdownMenu.RadioGroup value={viewMode} onValueChange={(mode) => onSelectView(mode as PeriodViewMode)}>
                  {(['week', 'month', 'year'] as const).map((mode) => <DropdownMenu.RadioItem key={mode} value={mode} className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-md px-3 text-sm outline-none data-[highlighted]:bg-accent data-[state=checked]:font-semibold data-[state=checked]:text-primary">{mode === 'week' ? '按周' : mode === 'month' ? '按月' : '按年'}<DropdownMenu.ItemIndicator>✓</DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>)}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
        <div role="group" aria-label="查看范围" className="hidden rounded-lg bg-secondary p-1 @3xl:inline-flex">
          {(['week', 'month', 'year'] as const).map((mode) => <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => onSelectView(mode)} className={`min-h-10 flex-1 rounded-md px-4 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 @3xl:min-h-8 ${viewMode === mode ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{mode === 'week' ? '按周' : mode === 'month' ? '按月' : '按年'}</button>)}
        </div>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {viewMode === 'month' && <div role="group" aria-label="月份分类" className="hidden gap-2 @3xl:grid @3xl:grid-cols-6 @5xl:grid-cols-12">
        {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => <button key={value} type="button" aria-label={`${year} 年 ${value} 月`} aria-pressed={month === value} onClick={() => chooseMonth(year, value)} className={`min-h-11 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${month === value ? 'border-primary bg-accent text-primary' : 'border-transparent bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'}`}>{value} 月</button>)}
      </div>}
      {viewMode === 'week' && <div ref={weekList} className="relative flex gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden @3xl:flex-wrap @3xl:gap-2 @3xl:overflow-visible">
        {weeks.map((week) => {
          const selected = selectedWeekKey === week.key
          const count = counts.get(week.key) ?? 0
          return <button key={week.key} type="button" aria-pressed={selected} title={formatCollectionWeekRange(week)} aria-label={`${week.key}，${formatCollectionWeekRange(week)}，${count} ${countUnit}`} onClick={() => onSelectWeek(week.key)} className={`flex min-h-11 min-w-0 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 @3xl:min-h-16 @3xl:w-32 @3xl:flex-col @3xl:py-2 @3xl:px-3 ${selected ? 'border-primary bg-accent text-primary' : 'border-transparent bg-secondary/50 text-foreground hover:border-primary/35 hover:bg-secondary'}`}>
            <span className="flex w-full items-center justify-between gap-1">
              <span className="text-sm font-semibold whitespace-nowrap"><span className="@3xl:hidden">W{week.index}</span><span className="hidden @3xl:inline">第 {week.index} 周</span></span>
              <span className={`inline-flex min-w-5 items-center justify-center rounded-full px-1 py-0.5 text-[11px] font-semibold tabular-nums ${selected ? 'bg-primary text-primary-foreground' : count > 0 ? 'bg-foreground text-background' : 'bg-card text-muted-foreground'}`}>{count}<span className="sr-only"> {countUnit}</span></span>
            </span>
            <span className="hidden w-full text-xs text-muted-foreground tabular-nums @3xl:inline">{week.startsOn.getDate()}–{week.endsOn.getDate()} 日</span>
          </button>
        })}
        {counts.has(null) && <button type="button" aria-pressed={selectedWeekKey === null} onClick={() => onSelectWeek(null)} className={`flex min-h-11 min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 @3xl:min-h-16 @3xl:w-32 ${selectedWeekKey === null ? 'border-primary bg-accent text-primary' : 'border-transparent bg-secondary/50 text-muted-foreground hover:border-primary/35 hover:bg-secondary'}`}>
          <Inbox className="size-4 shrink-0" /><span>{unassignedLabel}</span><span className={`inline-flex min-w-5 items-center justify-center rounded-full px-1 py-0.5 text-[11px] font-semibold tabular-nums ${selectedWeekKey === null ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground'}`}>{counts.get(null)}</span>
        </button>}
      </div>}
    </section>
  )
}
