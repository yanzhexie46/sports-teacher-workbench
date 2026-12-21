import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Database,
  LayoutDashboard,
  Menu,
  X,
  Radar,
  School,
  Trophy,
  Users,
  UsersRound,
} from 'lucide-react';
import { db } from '../db/db';
import { cx } from '../lib/format';
import type { AcademicYear } from '../db/types';

const MAIN_NAV = [
  { to: '/', label: '工作台', icon: LayoutDashboard, end: true },
  { to: '/plans', label: '教案库', icon: BookOpen },
  { to: '/progress', label: '教学进度', icon: CalendarCheck },
  { to: '/fitness', label: '体测与素质', icon: Activity },
  { to: '/profiles', label: '素质画像', icon: Radar },
  { to: '/meets', label: '田径运动会', icon: Trophy },
  { to: '/teams', label: '运动队', icon: Users },
];

const SETTING_NAV = [
  { to: '/settings/years', label: '学年学期', icon: CalendarDays },
  { to: '/settings/classes', label: '班级管理', icon: School },
  { to: '/settings/students', label: '学生名册', icon: UsersRound },
  { to: '/data', label: '数据备份', icon: Database },
];

function NavItem({
  to,
  label,
  icon: Icon,
  end,
  onNavigate,
}: {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cx(
          'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition',
          isActive
            ? 'bg-indigo-50 text-indigo-700'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={17} className={isActive ? 'text-indigo-600' : 'text-slate-400'} />
          <span>{label}</span>
        </>
      )}
    </NavLink>
  );
}

export default function AppLayout() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);
  const years = useLiveQuery<AcademicYear[]>(() => db.years.toArray(), []);
  const currentYear = years?.find((y) => y.isCurrent);
  const semester = useLiveQuery(async () => {
    if (!currentYear?.id) return undefined;
    const list = await db.semesters.where('yearId').equals(currentYear.id).toArray();
    return list.find((s) => s.isCurrent) ?? list[0];
  }, [currentYear?.id]);

  return (
    <div className="flex h-full min-h-screen bg-slate-50">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            体
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold text-slate-900">体育教师工作台</div>
            <div className="text-[11px] text-slate-400">Teaching Workbench</div>
          </div>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
          <div className="space-y-1">
            {MAIN_NAV.map((item) => (
              <NavItem key={item.to} {...item} />
            ))}
          </div>
          <div>
            <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              档案与设置
            </div>
            <div className="space-y-1">
              {SETTING_NAV.map((item) => (
                <NavItem key={item.to} {...item} />
              ))}
            </div>
          </div>
        </nav>

        <div className="border-t border-slate-200 px-4 py-3.5 text-xs">
          {currentYear ? (
            <>
              <div className="font-medium text-slate-700">{currentYear.name} 学年</div>
              <div className="mt-0.5 text-slate-400">{semester?.name ?? '未设置学期'}</div>
            </>
          ) : (
            <div className="text-slate-400">尚未创建学年</div>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1" onKeyDown={(event) => { if (event.key === 'Escape') setMenuOpen(false); }}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/90 px-6 py-2.5 backdrop-blur md:hidden">
          <span className="text-sm font-semibold text-slate-800">体育教师工作台</span>
          <button type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-label={menuOpen ? '关闭导航' : '打开导航'} onClick={() => setMenuOpen((open) => !open)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {menuOpen ? <nav id="mobile-navigation" aria-label="手机导航" className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-white p-3 md:hidden">
          {[...MAIN_NAV, ...SETTING_NAV].map((item) => <NavItem key={item.to} {...item} onNavigate={() => setMenuOpen(false)} />)}
        </nav> : null}
        <div key={location.pathname} className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-7">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

