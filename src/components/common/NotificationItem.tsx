import {
  AlarmClock,
  BadgeCheck,
  Ban,
  CheckCircle2,
  Flag,
  MessageCircle,
  Navigation,
  Star,
  UserPlus,
  UsersRound,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { timeAgo } from '@/lib/time';
import type { AppNotification, NotificationType } from '@/types/domain';
import { cn } from '@/utils/cn';

const META: Record<NotificationType, { icon: LucideIcon; tone: string }> = {
  ride_request: { icon: UserPlus, tone: 'bg-blue-50 text-blue-700' },
  ride_accepted: { icon: CheckCircle2, tone: 'bg-brand-50 text-brand-700' },
  ride_rejected: { icon: XCircle, tone: 'bg-red-50 text-red-600' },
  ride_cancelled: { icon: Ban, tone: 'bg-red-50 text-red-600' },
  new_message: { icon: MessageCircle, tone: 'bg-violet-50 text-violet-700' },
  ride_starting_soon: { icon: AlarmClock, tone: 'bg-saffron-50 text-saffron-600' },
  passenger_joined: { icon: UsersRound, tone: 'bg-brand-50 text-brand-700' },
  driver_approaching: { icon: Navigation, tone: 'bg-saffron-50 text-saffron-600' },
  ride_completed: { icon: Star, tone: 'bg-saffron-50 text-saffron-600' },
  verification_update: { icon: BadgeCheck, tone: 'bg-brand-50 text-brand-700' },
  report_update: { icon: Flag, tone: 'bg-ink-100 text-ink-600' },
};

export function notificationHref(notification: AppNotification, isAdmin = false): string {
  const { rideId, threadUserId } = notification.data;
  switch (notification.type) {
    case 'new_message':
      return rideId && threadUserId ? `/messages/${rideId}/${threadUserId}` : '/messages';
    case 'driver_approaching':
      return rideId ? `/rides/${rideId}/live` : '/my-rides';
    case 'verification_update':
      return notification.data.reupload ? '/verify?reupload=1' : '/verify';
    case 'report_update':
      return isAdmin ? '/admin/reports' : '/safety';
    default:
      return rideId ? `/rides/${rideId}` : '/my-rides';
  }
}

interface NotificationItemProps {
  notification: AppNotification;
  isAdmin?: boolean;
  onOpen?: (notification: AppNotification) => void;
  compact?: boolean;
}

export function NotificationItem({ notification, isAdmin, onOpen, compact }: NotificationItemProps) {
  const { icon: Icon, tone } = META[notification.type];
  const unread = notification.readAt === null;
  return (
    <Link
      to={notificationHref(notification, isAdmin)}
      onClick={() => onOpen?.(notification)}
      className={cn(
        'group relative flex items-start gap-3.5 rounded-xl px-4 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        compact ? 'py-3' : 'py-4',
        unread && 'bg-brand-50/40',
      )}
    >
      <span className={cn('mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl', tone)}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn('text-sm leading-snug', unread ? 'font-bold text-ink-900' : 'font-semibold text-ink-800')}>{notification.title}</span>
          <time dateTime={notification.createdAt} className="shrink-0 text-xs text-muted-foreground">
            {timeAgo(notification.createdAt)}
          </time>
        </span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">{notification.body}</span>
      </span>
      {unread && (
        <span className="mt-2 size-2.5 shrink-0 rounded-full bg-saffron-400" aria-hidden="true">
          <span className="sr-only">Unread</span>
        </span>
      )}
    </Link>
  );
}
