import {
  Bell,
  ChartColumn,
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

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: 'messages' | 'notifications';
}

export const appNav: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/find-ride', label: 'Find a ride', icon: Search },
  { to: '/offer-ride', label: 'Offer a ride', icon: SquarePlus },
  { to: '/my-rides', label: 'My rides', icon: RouteIcon },
  { to: '/messages', label: 'Messages', icon: MessageCircle, badge: 'messages' },
  { to: '/notifications', label: 'Notifications', icon: Bell, badge: 'notifications' },
];

export const accountNav: NavItem[] = [
  { to: '/profile', label: 'Profile', icon: UserRound },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/safety', label: 'Safety center', icon: ShieldCheck },
];

export const adminNav: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/rides', label: 'Rides', icon: ListChecks },
  { to: '/admin/reports', label: 'Reports', icon: Flag },
  { to: '/admin/analytics', label: 'Analytics', icon: ChartColumn },
];

export const publicNav: Array<{ to: string; label: string }> = [
  { to: '/how-it-works', label: 'How it works' },
  { to: '/routes', label: 'Routes' },
  { to: '/safety', label: 'Safety' },
  { to: '/about', label: 'About' },
];
