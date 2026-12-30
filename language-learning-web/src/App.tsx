import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { BookOpenText, Bookmark, ChevronRight, GraduationCap, Highlighter, LogOut, MessageCircle, PanelLeftClose, PanelLeftOpen, Sparkles, UserRound } from 'lucide-react'

import { AuthGate } from './components/AuthGate'
import { Button } from './components/ui/button'
import { useAuth } from './lib/auth'
import { useSidebarCollapse } from './lib/use-sidebar-collapse'
import { CollectionsPage } from './pages/CollectionsPage'
import { HighlightsPage } from './pages/HighlightsPage'
import { NotesPage } from './pages/NotesPage'

const MentorPage = lazy(() => import('./pages/MentorPage').then(module => ({ default: module.MentorPage })))

const NAV_ITEMS = [
  { to: '/notes', label: '知识库笔记', description: '整理知识，建立语言直觉', icon: BookOpenText, end: false },
  { to: '/highlights', label: '我的高亮', description: '从你的阅读中发现新知', icon: Highlighter, end: false },
  { to: '/collections', label: '我的收藏', description: '留住好词好句，标出灵感', icon: Bookmark, end: false },
  { to: '/mentor', label: '意境', description: '通过意境，真正理解英语', icon: MessageCircle, end: false },
]

function Shell() {
  const { user, supabaseReady, signOut } = useAuth()
  const location = useLocation()
  const [navigationCollapsed, setNavigationCollapsed] = useSidebarCollapse('main-sidebar-collapsed')

  useEffect(() => {
    document.title = 'Language Lab'
  }, [location])

  const current = NAV_ITEMS.find((item) => item.to === location.pathname) ?? NAV_ITEMS[0]

  return (
    <div className="flex h-dvh min-w-0 flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:flex-row">
      <nav id="main-navigation" aria-label="主导航" className={`order-last flex w-full shrink-0 flex-col border-t bg-card px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:order-first md:border-t-0 md:border-r md:px-3 md:py-6 ${navigationCollapsed ? 'md:w-18' : 'md:w-60'}`}>
        <div className={`hidden items-center gap-3 md:mb-10 md:flex ${navigationCollapsed ? 'justify-center' : 'px-2'}`}>
          <span title="Language Lab" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/20">
            <GraduationCap className="size-5" />
          </span>
          <div className={navigationCollapsed ? 'sr-only' : 'min-w-0'}>
            <h1 className="text-base font-bold tracking-tight">Language Lab</h1>
            <p className="text-xs text-muted-foreground">Understand, don't memorize.</p>
          </div>
        </div>
        {!navigationCollapsed && <p className="hidden px-3 pb-3 text-[11px] font-semibold tracking-[0.16em] text-muted-foreground uppercase md:block">学习空间</p>}
        <div className="grid grid-cols-4 gap-1 md:flex md:flex-col">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                aria-label={item.label}
                title={item.label}
                className={({ isActive }) =>
                  `flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-2 text-xs whitespace-nowrap transition-colors md:min-h-0 md:w-full md:flex-row md:justify-start md:py-2.5 md:text-base ${navigationCollapsed ? 'md:justify-center' : 'md:gap-3 md:px-3'} ${
                    isActive
                      ? 'bg-accent font-semibold text-primary'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  }`
                }
              >
                <Icon className="size-4 shrink-0" />
                <span className={navigationCollapsed ? 'md:sr-only' : ''}>{item.label}</span>
              </NavLink>
            )
          })}
        </div>
        <div className={`mt-auto hidden border-t pt-5 md:block ${navigationCollapsed ? '' : 'px-2'}`}>
          {supabaseReady && user ? (
            <div className={`flex items-center gap-2 ${navigationCollapsed ? 'flex-col' : ''}`}>
              <span title={user.email} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-primary"><UserRound className="size-4" /></span>
              <span className={navigationCollapsed ? 'sr-only' : 'min-w-0 flex-1 truncate text-xs text-muted-foreground'} title={user.email}>{user.email}</span>
              <Button variant="ghost" size="icon" className="size-8" aria-label="退出登录" title="退出登录" onClick={() => void signOut()}><LogOut /></Button>
            </div>
          ) : (
            <p className={navigationCollapsed ? 'sr-only' : 'text-xs leading-relaxed text-muted-foreground'}>每天一点点，让语言成为直觉。</p>
          )}
        </div>
      </nav>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-card/80 px-4 sm:h-16 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 text-base">
            <Button variant="ghost" size="icon-sm" className="hidden md:inline-flex" aria-label={navigationCollapsed ? '展开主导航' : '收起主导航'} title={navigationCollapsed ? '展开主导航' : '收起主导航'} aria-expanded={!navigationCollapsed} aria-controls="main-navigation" onClick={() => setNavigationCollapsed((current) => !current)}>
              {navigationCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <span className="hidden text-muted-foreground sm:inline">学习空间</span>
            <ChevronRight className="hidden size-4 text-muted-foreground/60 sm:inline" />
            <span className="font-semibold">{current.label}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles className="size-4 text-primary" />
            <span className="hidden sm:inline">{current.description}</span>
            {supabaseReady && user && <Button variant="ghost" size="icon" className="size-8 md:hidden" aria-label="退出登录" onClick={() => void signOut()}><LogOut /></Button>}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Routes>
            <Route path="/" element={<Navigate to="/notes" replace />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/highlights" element={<HighlightsPage />} />
            <Route path="/collections" element={<CollectionsPage />} />
            <Route path="/mentor" element={<Suspense fallback={<p role="status" className="p-6 text-muted-foreground">正在准备意境…</p>}><MentorPage /></Suspense>} />
          </Routes>
        </div>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <AuthGate>
      <Shell />
    </AuthGate>
  )
}
