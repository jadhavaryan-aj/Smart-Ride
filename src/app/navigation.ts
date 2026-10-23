import {
  Bell,
  ChartColumn,
  ClipboardCheck,
  Flag,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  MessageCircle,
  Route as RouteIcon,
  Search,
  Settings,
  ShieldCheck,
  SquarePlus,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ParseKeys } from 'i18next';

/** A translation key from src/i18n/locales/en.json (checked at compile time). */
export type NavKey = ParseKeys;

export interface NavItem {
  to: string;
  /** English wording, used where a translation is not provided (the administrators' console). */
  label: string;
  /** Translation key for the member-facing navigation. */
  labelKey?: NavKey;
  icon: LucideIcon;
  end?: boolean;
  badge?: 'messages' | 'notifications';
}

export const appNav: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/find-ride', label: 'Find a ride', labelKey: 'nav.findRide', icon: Search },
  { to: '/offer-ride', label: 'Offer a ride', labelKey: 'nav.offerRide', icon: SquarePlus },
  { to: '/my-rides', label: 'My rides', labelKey: 'nav.myRides', icon: RouteIcon },
  { to: '/messages', label: 'Messages', labelKey: 'nav.messages', icon: MessageCircle, badge: 'messages' },
  { to: '/notifications', label: 'Notifications', labelKey: 'nav.notifications', icon: Bell, badge: 'notifications' },
];

export const accountNav: NavItem[] = [
  { to: '/profile', label: 'Profile', labelKey: 'nav.profile', icon: UserRound },
  { to: '/settings', label: 'Settings', labelKey: 'nav.settings', icon: Settings },
  { to: '/safety', label: 'Safety center', labelKey: 'nav.safetyCenter', icon: ShieldCheck },
];

export const adminNav: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/applications', label: 'Applications', icon: ClipboardCheck },
  { to: '/admin/rides', label: 'Rides', icon: ListChecks },
  { to: '/admin/reports', label: 'Reports', icon: Flag },
  { to: '/admin/analytics', label: 'Analytics', icon: ChartColumn },
];

export const publicNav: Array<{ to: string; label: string; labelKey: NavKey }> = [
  { to: '/how-it-works', label: 'How it works', labelKey: 'nav.howItWorks' },
  { to: '/routes', label: 'Routes', labelKey: 'nav.routes' },
  { to: '/safety', label: 'Safety', labelKey: 'nav.safety' },
  { to: '/track', label: 'Track application', labelKey: 'nav.track' },
  { to: '/about', label: 'About', labelKey: 'nav.about' },
];
