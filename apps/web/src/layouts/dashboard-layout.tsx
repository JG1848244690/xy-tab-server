import { Link, Outlet } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import { DashboardNav } from '@/components/dashboard-nav'
import { UserNav } from '@/components/user-nav'
import { ThemeToggle } from '@/components/theme-toggle'
import { ThemeColorToggle } from '@/components/theme-color-toggle'
import { TodosDropdown } from '@/components/todos-dropdown'
import { PinnedCountdown } from '@/components/pinned-countdown'
import { RouteLoadingIndicator } from '@/components/route-loading-indicator'
import { EmailVerificationBanner } from '@/components/email-verification-banner'
import { useState, useEffect } from 'react'
import BreadCrumb from '@/components/breadcrumb'
import './dashboard-layout.css'
export default function DashboardLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [isOpening, setIsOpening] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const handleOpen = () => {
    setMobileMenuOpen(true)
    setTimeout(() => setIsOpening(true), 10)
  }

  const handleClose = () => {
    setIsOpening(false)
    setTimeout(() => {
      setMobileMenuOpen(false)
    }, 300)
  }

  return (
    <div className="dashboard-shell flex min-h-screen w-full">
      <RouteLoadingIndicator />
      {/* 移动端侧栏 */}
      {mobileMenuOpen && (
        <>
          <div
            className={`fixed inset-0 bg-black/50 z-40 lg:hidden transition-opacity duration-300 ${
              isOpening ? 'opacity-100' : 'opacity-0'
            }`}
            onClick={handleClose}
          />
          <div
            className={`fixed top-0 left-0 right-0 h-auto bg-card border-b border-border z-50 lg:hidden shadow-lg transition-transform duration-300 ${
              isOpening ? 'translate-y-0' : '-translate-y-full'
            }`}
          >
            <div className="flex h-15 items-center border-b border-sidebar-border px-6 justify-between">
              <Link
                className="flex items-center gap-2 font-semibold text-primary hover:text-primary/80 transition-colors"
                to="/home"
              >
                <img
                  src="/icon-96.png"
                  alt="序言"
                  className="h-7 w-7 rounded-md object-cover"
                />
                <span>序言</span>
              </Link>
              <button
                onClick={handleClose}
                className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto py-2">
              <DashboardNav />
            </div>
          </div>
        </>
      )}

      <div className="flex flex-col min-h-screen lg:h-screen flex-1 min-w-0">
        <header className="dashboard-header sticky top-0 z-10 flex h-14 items-center gap-1.5 border-b border-border bg-background px-3 sm:gap-4 sm:px-6 lg:h-15 lg:gap-3 lg:px-4 xl:gap-5 xl:px-6">
          <Link to="/home" title="序言" className="hidden shrink-0 items-center gap-2.5 rounded-sm hover:text-primary lg:flex">
            <img src="/icon-96.png" alt="" className="size-7 rounded-sm object-cover" />
            <span className="font-serif text-[15px]">序言</span>
          </Link>
          <button
            onClick={handleOpen}
            className="lg:hidden p-1.5 hover:bg-primary/10 rounded transition-colors"
            aria-label="打开菜单"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 overflow-hidden lg:hidden">
            <BreadCrumb />
          </div>
          <DashboardNav variant="header" />
          {mounted && (
            <div className="contents lg:flex lg:shrink-0 lg:items-center lg:gap-2 lg:border-l lg:border-border lg:pl-3">
              <PinnedCountdown />
              <TodosDropdown />
              <ThemeColorToggle />
              <ThemeToggle />
              <UserNav />
            </div>
          )}
        </header>
        <main className="dashboard-main flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto py-4">
          <EmailVerificationBanner />
          <Outlet />
        </main>
        <footer className="flex-none border-t border-border px-6 py-2 text-center text-[11px] text-muted-foreground">
          <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>个人学习与技术交流用途 · 内容仅供学习参考</span>
            <Link to="/terms" className="transition-colors hover:text-foreground">服务条款</Link>
            <Link to="/privacy" className="transition-colors hover:text-foreground">隐私政策</Link>
            <a
              href="https://beian.miit.gov.cn/"
              target="_blank"
              rel="nofollow noopener"
              className="transition-colors hover:text-foreground"
            >
              晋ICP备2026005328号
            </a>
          </span>
        </footer>
      </div>
    </div>
  )
}
