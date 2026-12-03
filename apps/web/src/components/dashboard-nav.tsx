import { Link, useLocation } from 'react-router-dom'
import { Activity, BookOpenText, CalendarCheck2, ChartNoAxesColumnIncreasing, FileText, FolderOpen, House, Images, LockKeyhole, Settings, ShieldCheck, Workflow, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth-store'

interface NavItem {
  title: string
  href: string
  icon: LucideIcon
  /** 仅 admin 可见(显隐在前,权限边界在后端 requireAdmin/adminOnly) */
  adminOnly?: boolean
  fileLibraryOwnerOnly?: boolean
  children?: Record<string, { breadcrumb: (id: string) => string }>
}

interface DashboardNavProps {
  variant?: 'header' | 'menu'
}

export const navItems: NavItem[] = [
  {
    title: '首页',
    href: '/home',
    icon: House,
  },
  {
    title: '打卡',
    href: '/todos',
    icon: CalendarCheck2,
  },
  {
    title: '题库',
    href: '/test-center',
    icon: BookOpenText,
    children: {
      'practice/[id]': {
        breadcrumb: (id: string) => `题目详情`,
      },
    },
  },
  {
    title: '画板',
    href: '/drawer',
    icon: Workflow,
  },
  {
    // 审核:只有 admin 能看到(AI 前置审核 + 人工裁决 + 打回记录)。
    // 名字统一用「审核」——新题先进这里,过审才进题库(2026-10-26)
    title: '审核',
    href: '/review',
    icon: ShieldCheck,
    adminOnly: true,
  },
  {
    title: '监控',
    href: '/system-monitor',
    icon: Activity,
    adminOnly: true,
  },
  {
    // 图库:图片统一管理(上传/引用检查/清理),仅 admin
    title: '图库',
    href: '/media',
    icon: Images,
    adminOnly: true,
  },
  { title: '文件', href: '/resources', icon: FolderOpen, fileLibraryOwnerOnly: true },
  { title: '私库', href: '/private-gallery', icon: LockKeyhole, fileLibraryOwnerOnly: true },
  {
    // 文章:原创 markdown + 外部荐文;合集是它下面的第二个 tab,不单独占菜单
    title: '文章',
    href: '/articles',
    icon: FileText,
    adminOnly: true,
  },
  {
    title: '统计',
    href: '/statistics',
    icon: ChartNoAxesColumnIncreasing,
  },
  {
    title: '设置',
    href: '/settings',
    icon: Settings,
  },
]

export function DashboardNav({ variant = 'menu' }: DashboardNavProps) {
  const { pathname } = useLocation()
  const role = useAuthStore((s) => s.user?.role)
  const ownsFileLibraries = useAuthStore((s) => s.user?.fileLibraries)
  const visibleItems = navItems.filter((item) => (!item.adminOnly || role === 'admin') && (!item.fileLibraryOwnerOnly || ownsFileLibraries))
  const horizontal = variant === 'header'

  return (
    <nav aria-label="模块导航" className={horizontal
      ? 'hidden min-w-0 flex-1 self-stretch overflow-x-auto [scrollbar-width:none] lg:flex'
      : 'grid items-start gap-0.5 px-2 text-sm'}>
      {visibleItems.map((item) => {
        const Icon = item.icon
        const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`)

        return (
          <Link
            key={item.href}
            to={item.href}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative flex items-center whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              horizontal
                ? 'shrink-0 gap-1.5 px-1.5 text-sm focus-visible:-outline-offset-2 xl:px-2 2xl:px-3'
                : 'gap-3 rounded-md px-2.5 py-2 focus-visible:outline-offset-2',
              isActive
                ? cn('font-medium text-primary', !horizontal && 'bg-primary/10')
                : horizontal ? 'text-muted-foreground hover:bg-accent/50 hover:text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {isActive && (
              <span aria-hidden="true" className={cn('absolute rounded-full bg-primary', horizontal
                ? 'inset-x-1.5 bottom-0 h-0.5 xl:inset-x-2'
                : 'inset-y-2 left-0 w-0.5')} />
            )}
            <Icon aria-hidden="true" className={cn('size-4 shrink-0', horizontal && 'hidden min-[1366px]:block')} />
            <span>{item.title}</span>
          </Link>
        )
      })}
    </nav>
  )
}
