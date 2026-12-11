import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

const MIN_WIDTH = 192
const MAX_WIDTH = 480
const DEFAULT_WIDTH = 256

function maxSidebarWidth(layout: HTMLDivElement | null, contentReserve: number) {
  const width = layout?.getBoundingClientRect().width ?? 0
  return width > 0 ? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width - contentReserve)) : MAX_WIDTH
}

export function useSidebarResize(storageKey: string, contentReserve: number, layoutReady = true) {
  const [preferredWidth, setPreferredWidth] = useState(() => {
    try {
      const saved = window.localStorage.getItem(storageKey)
      const width = saved === null ? DEFAULT_WIDTH : Number(saved)
      return Number.isFinite(width) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)) : DEFAULT_WIDTH
    } catch {
      return DEFAULT_WIDTH
    }
  })
  const [availableMaxWidth, setAvailableMaxWidth] = useState(MAX_WIDTH)
  const sidebarWidth = Math.min(preferredWidth, availableMaxWidth)
  const layoutRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)

  function resize(width: number, max: number) {
    setAvailableMaxWidth(max)
    const next = Math.min(max, Math.max(MIN_WIDTH, width))
    if (next !== sidebarWidth) setPreferredWidth(next)
  }

  function stopDragging(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(preferredWidth))
    } catch {
      // Width can still be adjusted when browser storage is unavailable.
    }
  }, [preferredWidth, storageKey])

  useEffect(() => {
    if (!layoutReady) return
    const fitToLayout = () => setAvailableMaxWidth(maxSidebarWidth(layoutRef.current, contentReserve))
    fitToLayout()
    window.addEventListener('resize', fitToLayout)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitToLayout)
    if (layoutRef.current) observer?.observe(layoutRef.current)
    return () => {
      window.removeEventListener('resize', fitToLayout)
      observer?.disconnect()
    }
  }, [contentReserve, layoutReady])

  const separatorProps = {
    role: 'separator',
    'aria-orientation': 'vertical' as const,
    'aria-valuemin': MIN_WIDTH,
    'aria-valuemax': availableMaxWidth,
    'aria-valuenow': sidebarWidth,
    tabIndex: 0,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || dragRef.current) return
      event.preventDefault()
      event.currentTarget.focus()
      event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: sidebarWidth }
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      resize(drag.startWidth + event.clientX - drag.startX, maxSidebarWidth(layoutRef.current, contentReserve))
    },
    onPointerUp: stopDragging,
    onPointerCancel: stopDragging,
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
    },
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const max = maxSidebarWidth(layoutRef.current, contentReserve)
      let width: number
      switch (event.key) {
        case 'ArrowLeft': width = sidebarWidth - 16; break
        case 'ArrowRight': width = sidebarWidth + 16; break
        case 'Home': width = MIN_WIDTH; break
        case 'End': width = max; break
        default: return
      }
      event.preventDefault()
      resize(width, max)
    },
  }

  return { layoutRef, sidebarWidth, separatorProps }
}
