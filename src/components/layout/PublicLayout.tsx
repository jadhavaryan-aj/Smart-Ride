import { Menu } from 'lucide-react';
import { Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { publicNav } from '@/app/navigation';
import { useAuth } from '@/app/providers';
import { Logo, PoweredBy } from '@/components/brand/brand';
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

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 md:px-8">
        <Link to="/" aria-label="SmartRide home" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo />
        </Link>
        <nav aria-label="Primary" className="ml-4 hidden items-center gap-1 md:flex">
          {publicNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn('rounded-lg px-3 py-2 text-sm font-medium transition-colors', isActive ? 'text-ink-900' : 'text-ink-500 hover:bg-muted hover:text-ink-900')
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {signedIn ? (
            <Button asChild>
              <Link to="/dashboard">Open SmartRide</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link to="/login">Log in</Link>
              </Button>
              <Button asChild>
                <Link to="/signup">Get started</Link>
              </Button>
            </>
          )}
        </div>
        <Button variant="ghost" size="icon" className="ml-auto md:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
          <Menu />
        </Button>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">SmartRide navigation</SheetDescription>
          <Logo className="mb-8" />
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            {publicNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn('rounded-lg px-3 py-3 text-base font-medium', isActive ? 'bg-brand-50 text-brand-900' : 'text-ink-700 hover:bg-muted')
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto flex flex-col gap-2 pt-8">
            {signedIn ? (
              <Button asChild size="lg">
                <Link to="/dashboard">Open SmartRide</Link>
              </Button>
            ) : (
              <>
                <Button asChild size="lg">
                  <Link to="/signup">Get started</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link to="/login">Log in</Link>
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
  return (
    <footer className="border-t bg-card">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            Smarter campus travel, together. Verified {campusConfig.collegeShortName} students, faculty and staff sharing free rides.
          </p>
        </div>
        <FooterColumn
          title="Product"
          links={[
            { to: '/find-ride', label: 'Find a ride' },
            { to: '/offer-ride', label: 'Offer a ride' },
            { to: '/routes', label: 'Campus routes' },
            { to: '/how-it-works', label: 'How it works' },
          ]}
        />
        <FooterColumn
          title="Trust"
          links={[
            { to: '/safety', label: 'Safety center' },
            { to: '/about', label: 'About SmartRide' },
          ]}
        />
        <FooterColumn
          title="Account"
          links={[
            { to: '/login', label: 'Log in' },
            { to: '/signup', label: 'Create an account' },
          ]}
        />
      </div>
      <div className="border-t">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-5 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between md:px-8">
          <p className="max-w-2xl leading-relaxed">
            {campusConfig.affiliationNote} Statistics and testimonials on the public pages are demo placeholders until real rides exist.
          </p>
          <div className="flex items-center gap-4">
            <span>© {new Date().getFullYear()} SmartRide</span>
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
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to main content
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
