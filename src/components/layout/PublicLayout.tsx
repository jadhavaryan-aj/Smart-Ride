import { Menu } from 'lucide-react';
import { Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { publicNav } from '@/app/navigation';
import { useAuth } from '@/app/providers';
import { Logo, PoweredBy } from '@/components/brand/brand';
import { LanguageSelector } from '@/components/common/LanguageSelector';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { PageSkeleton } from '@/components/ui/states';
import { campusConfig } from '@/config/campus';
import { cn } from '@/utils/cn';
import { useEffect } from 'react';

function PublicHeader() {
  const { status } = useAuth();
  const [open, setOpen] = useState(false);
  const signedIn = status === 'authenticated';
  const location = useLocation();
  const { t } = useTranslation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-8">
        <Link to="/" aria-label={t('nav.homeLink')} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
        </Link>
        <nav aria-label={t('nav.primary')} className="ml-4 hidden items-center gap-1 md:flex">
          {publicNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn('rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'text-ink-900' : 'text-ink-500 hover:bg-muted hover:text-ink-900')
              }
            >
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <LanguageSelector compact />
          {signedIn ? (
            <Button asChild>
              <Link to="/dashboard">{t('nav.openApp')}</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link to="/login">{t('nav.login')}</Link>
              </Button>
              <Button asChild>
                <Link to="/signup">{t('nav.getStarted')}</Link>
              </Button>
            </>
          )}
        </div>
        <Button variant="ghost" size="icon" className="ml-auto md:hidden" aria-label={t('nav.openMenu')} onClick={() => setOpen(true)}>
          <Menu />
        </Button>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right">
          <SheetTitle className="sr-only">{t('nav.menu')}</SheetTitle>
          <SheetDescription className="sr-only">{t('nav.navigation')}</SheetDescription>
          <Logo className="mb-8" />
          <nav aria-label={t('nav.mobile')} className="flex flex-col gap-1">
            {publicNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn('rounded-lg px-3 py-3 text-base font-medium', isActive ? 'bg-brand-50 text-brand-900' : 'text-ink-700 hover:bg-muted')
                }
              >
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto flex flex-col gap-2 pt-8">
            <LanguageSelector className="w-full" />
            {signedIn ? (
              <Button asChild size="lg">
                <Link to="/dashboard">{t('nav.openApp')}</Link>
              </Button>
            ) : (
              <>
                <Button asChild size="lg">
                  <Link to="/signup">{t('nav.getStarted')}</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link to="/login">{t('nav.login')}</Link>
                </Button>
              </>
            )}
            <PoweredBy className="mt-4 justify-center" />
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

export function PublicFooter() {
  const { t } = useTranslation();
  return (
    <footer className="border-t bg-card">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            {t('footer.tagline', { college: campusConfig.collegeShortName })}
          </p>
        </div>
        <FooterColumn
          title={t('footer.product')}
          links={[
            { to: '/find-ride', label: t('nav.findRide') },
            { to: '/offer-ride', label: t('nav.offerRide') },
            { to: '/routes', label: t('footer.campusRoutes') },
            { to: '/how-it-works', label: t('nav.howItWorks') },
          ]}
        />
        <FooterColumn
          title={t('footer.trust')}
          links={[
            { to: '/safety', label: t('nav.safetyCenter') },
            { to: '/track', label: t('nav.track') },
            { to: '/about', label: t('footer.aboutSmartRide') },
          ]}
        />
        <FooterColumn
          title={t('footer.account')}
          links={[
            { to: '/login', label: t('nav.login') },
            { to: '/signup', label: t('footer.createAccount') },
          ]}
        />
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-5 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between md:px-8">
          <p className="max-w-2xl leading-relaxed">
            {campusConfig.affiliationNote}
          </p>
          <div className="flex items-center gap-4">
            <span>{t('footer.copyright', { year: new Date().getFullYear() })}</span>
            <PoweredBy />
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: Array<{ to: string; label: string }> }) {
  return (
    <nav aria-label={title}>
      <h2 className="mb-3 font-display text-sm font-bold">{title}</h2>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.to}>
            <Link to={link.to} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PublicLayout() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        {t('nav.skipToContent')}
      </a>
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </main>
      <PublicFooter />
    </div>
  );
}
