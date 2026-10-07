import { BadgeCheck, Gift, Leaf } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { Logo, PoweredBy } from '@/components/brand/brand';
import { campusConfig } from '@/config/campus';

const POINTS = [
  { icon: BadgeCheck, text: 'Only verified campus members can offer or join rides' },
  { icon: Gift, text: 'Completely free — no fares, no fees, no commission' },
  { icon: Leaf, text: 'Transparent estimates of the CO₂ each shared ride avoids' },
];

export function AuthLayout() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-950 p-12 text-white lg:flex lg:flex-col">
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full text-brand-800/70" viewBox="0 0 600 900" preserveAspectRatio="xMidYMid slice" fill="none">
          <path d="M-40 760C140 760 160 520 330 520S470 330 640 300" stroke="currentColor" strokeWidth="26" strokeLinecap="round" />
          <circle cx="330" cy="520" r="20" fill="currentColor" />
          <circle cx="620" cy="304" r="20" fill="#FFB020" opacity="0.7" />
          <circle cx="120" cy="762" r="20" fill="currentColor" />
        </svg>
        <Link to="/" aria-label="SmartRide home" className="relative w-fit">
          <Logo tone="light" size="lg" />
        </Link>
        <div className="relative mt-auto max-w-md">
          <p className="font-display text-sm font-extrabold uppercase tracking-[0.38em] text-brand-300">Smart Ride</p>
          <h2 className="mt-4 font-display text-4xl font-extrabold leading-tight tracking-tight">Your campus. Your route. Your ride.</h2>
          <ul className="mt-9 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-[15px] text-white/80">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="size-4 text-brand-300" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
          <p className="mt-10 text-xs text-white/45">{campusConfig.collegeName}</p>
          <PoweredBy tone="light" className="mt-3" />
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col bg-background">
        <div className="px-5 pt-6 lg:hidden">
          <Link to="/" aria-label="SmartRide home" className="inline-block">
            <Logo />
          </Link>
        </div>
        <main id="main-content" className="flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-md">
            <Outlet />
          </div>
        </main>
        <footer className="flex items-center justify-between gap-4 px-5 pb-6 text-xs text-muted-foreground sm:px-10">
          <Link to="/safety" className="hover:text-foreground">
            Safety center
          </Link>
          <PoweredBy />
        </footer>
      </div>
    </div>
  );
}
