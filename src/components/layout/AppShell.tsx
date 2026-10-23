import { useQueryClient } from '@tanstack/react-query';
import { Bell, LayoutDashboard, LayoutGrid, LogOut, Menu, MessageCircle, Route as RouteIcon, Search, ShieldAlert, SquarePlus, UserRound } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { accountNav, adminNav, appNav, type NavItem, type NavKey } from '@/app/navigation';
import { useApi, useAuth } from '@/app/providers';
import { Logo, PoweredBy } from '@/components/brand/brand';
import { VerifiedBadge } from '@/components/common/badges';
import { LanguageSelector } from '@/components/common/LanguageSelector';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menus';
import { UserAvatar } from '@/components/ui/primitives';
import { PageSkeleton } from '@/components/ui/states';
import { useRealtimeSync, useUnreadCounts } from '@/hooks/data';
import { cn } from '@/utils/cn';
import { DemoBar } from './DemoBar';

type Counts = { messages: number; notifications: number };

function CountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn('inline-flex min-w-5 items-center justify-center rounded-full bg-saffron-400 px-1.5 text-[11px] font-bold leading-5 text-ink-900', className)}
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function SidebarLink({ item, counts, onNavigate }: { item: NavItem; counts: Counts; onNavigate?: () => void }) {
  const { t } = useTranslation();
  const Icon = item.icon;
  const count = item.badge ? counts[item.badge] : 0;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
          isActive ? 'bg-brand-50 text-brand-900' : 'text-ink-600 hover:bg-muted hover:text-ink-900',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span aria-hidden="true" className="absolute inset-y-2 -left-3 w-1 rounded-r-full bg-brand-600" />}
          <Icon className={cn('size-[18px]', isActive ? 'text-brand-700' : 'text-ink-400 group-hover:text-ink-600')} aria-hidden="true" />
          <span className="flex-1">{item.labelKey ? t(item.labelKey) : item.label}</span>
          <CountBadge count={count} />
        </>
      )}
    </NavLink>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { profile, isAdmin } = useAuth();
  const counts = useUnreadCounts();
  return (
    <div className="flex h-full flex-col">
      <div className="px-6 pb-4 pt-6">
        <Link to="/dashboard" onClick={onNavigate} aria-label={t('nav.homeLink')}>
          <Logo />
        </Link>
      </div>
      <nav aria-label={t('nav.main')} className="flex-1 space-y-6 overflow-y-auto px-3 pb-4">
        <div className="space-y-1">
          {appNav.map((item) => (
            <SidebarLink key={item.to} item={item} counts={counts} onNavigate={onNavigate} />
          ))}
        </div>
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">{t('nav.account')}</p>
          {accountNav.map((item) => (
            <SidebarLink key={item.to} item={item} counts={counts} onNavigate={onNavigate} />
          ))}
        </div>
        {isAdmin && (
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">{t('nav.administration')}</p>
            {adminNav.map((item) => (
              <SidebarLink key={item.to} item={item} counts={counts} onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </nav>
      <div className="space-y-3 border-t px-4 py-4">
        {profile && (
          <Link to="/profile" onClick={onNavigate} className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted">
            <UserAvatar name={profile.fullName} src={profile.avatarUrl} size="md" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{profile.fullName}</span>
              <VerifiedBadge status={profile.verificationStatus} />
            </span>
          </Link>
        )}
        <PoweredBy className="px-2" />
      </div>
    </div>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const api = useApi();
  const { profile, isAdmin } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  if (!profile) return null;

  const signOut = async () => {
    await api.auth.signOut();
    queryClient.clear();
    navigate('/login');
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          aria-label={t('nav.openAccountMenu')}
        >
          <UserAvatar name={profile.fullName} src={profile.avatarUrl} size="md" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <div className="px-2.5 py-2">
          <p className="truncate text-sm font-semibold">{profile.fullName}</p>
          <p className="truncate text-xs text-muted-foreground">{profile.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserRound /> {t('nav.profile')}
        </DropdownMenuItem>
        {accountNav
          .filter((item) => item.to !== '/profile')
          .map((item) => (
            <DropdownMenuItem key={item.to} onSelect={() => navigate(item.to)}>
              <item.icon /> {item.labelKey ? t(item.labelKey) : item.label}
            </DropdownMenuItem>
          ))}
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('nav.administration')}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => navigate('/admin')}>
              <LayoutGrid /> Admin dashboard
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => void signOut()}>
          <LogOut /> {t('nav.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Topbar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const counts = useUnreadCounts();
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:px-8">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('nav.openMenu')} onClick={onOpenMenu}>
        <Menu />
      </Button>
      <Link to="/dashboard" className="lg:hidden" aria-label={t('nav.homeLink')}>
        <Logo size="sm" />
      </Link>
      <div className="flex-1" />
      {profile && profile.verificationStatus !== 'verified' && (
        <Link
          to="/verify"
          className="hidden items-center gap-1.5 rounded-full bg-saffron-50 px-3 py-1.5 text-xs font-semibold text-saffron-700 ring-1 ring-saffron-200 transition-colors hover:bg-saffron-100 sm:inline-flex"
        >
          <ShieldAlert className="size-3.5" aria-hidden="true" />
          {t('nav.finishVerification')}
        </Link>
      )}
      <LanguageSelector compact className="hidden sm:flex" />
      <Button asChild variant="ghost" size="icon" className="relative">
        <Link to="/notifications" aria-label={counts.notifications > 0 ? `Notifications, ${counts.notifications} unread` : 'Notifications'}>
          <Bell />
          {counts.notifications > 0 && <span aria-hidden="true" className="absolute right-2 top-2 size-2.5 rounded-full bg-saffron-400 ring-2 ring-background" />}
        </Link>
      </Button>
      <UserMenu />
    </header>
  );
}

interface BottomItem {
  to: string;
  labelKey: NavKey;
  icon: typeof Search;
  primary?: boolean;
  badge?: 'messages';
}

const BOTTOM_ITEMS: BottomItem[] = [
  { to: '/dashboard', labelKey: 'nav.bottomHome', icon: LayoutDashboard },
  { to: '/find-ride', labelKey: 'nav.bottomFind', icon: Search },
  { to: '/offer-ride', labelKey: 'nav.bottomOffer', icon: SquarePlus, primary: true },
  { to: '/my-rides', labelKey: 'nav.bottomRides', icon: RouteIcon },
  { to: '/messages', labelKey: 'nav.bottomChat', icon: MessageCircle, badge: 'messages' },
];

function BottomNav() {
  const { t } = useTranslation();
  const counts = useUnreadCounts();
  return (
    <nav aria-label={t('nav.primary')} className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur lg:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-5 items-end px-2 pt-1.5">
        {BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.to} className="flex justify-center">
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'relative flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold transition-colors',
                    item.primary ? 'text-ink-700' : isActive ? 'text-brand-700' : 'text-ink-400 hover:text-ink-700',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {item.primary ? (
                      <span
                        className={cn(
                          '-mt-5 flex size-12 items-center justify-center rounded-2xl text-white shadow-raised ring-4 ring-card transition-transform active:scale-95',
                          isActive ? 'bg-brand-800' : 'bg-primary',
                        )}
                      >
                        <Icon className="size-6" aria-hidden="true" />
                      </span>
                    ) : (
                      <span className="relative">
                        <Icon className={cn('size-[22px]', isActive && 'stroke-[2.4]')} aria-hidden="true" />
                        {item.badge && counts[item.badge] > 0 && (
                          <span className="absolute -right-2 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-saffron-400 px-1 text-[10px] font-bold leading-4 text-ink-900">
                            <span className="sr-only">{counts[item.badge]} unread</span>
                            <span aria-hidden="true">{counts[item.badge] > 9 ? '9+' : counts[item.badge]}</span>
                          </span>
                        )}
                      </span>
                    )}
                    <span>{t(item.labelKey)}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  useRealtimeSync();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const reduce = useReducedMotion();

  return (
    <div className="min-h-dvh bg-background lg:pl-64">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t('nav.skipToContent')}
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r bg-card lg:block">
        <SidebarContent />
      </aside>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" hideClose className="p-0">
          <SheetTitle className="sr-only">{t('nav.menu')}</SheetTitle>
          <SheetDescription className="sr-only">{t('nav.navigation')}</SheetDescription>
          <SidebarContent onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-h-dvh flex-col">
        <DemoBar />
        <Topbar onOpenMenu={() => setMenuOpen(true)} />
        <main id="main-content" tabIndex={-1} className="flex-1 pb-28 outline-none lg:pb-10">
          <motion.div
            key={location.pathname}
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          >
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </motion.div>
        </main>
        <BottomNav />
      </div>
    </div>
  );
}
