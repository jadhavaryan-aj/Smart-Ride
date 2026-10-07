import { useQuery } from '@tanstack/react-query';
import { MessagesSquare } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useApi, useProfile } from '@/app/providers';
import { PageContainer } from '@/components/common/layout-bits';
import { Card, UserAvatar } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { ChatThread } from '@/features/chat/ChatThread';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { formatDateLabel, formatTime, timeAgo } from '@/lib/time';
import { cn } from '@/utils/cn';

export default function MessagesPage() {
  useDocumentTitle('Messages');
  const api = useApi();
  const profile = useProfile();
  const { rideId, threadUserId } = useParams();
  const threads = useQuery({ queryKey: qk.threads, queryFn: () => api.messages.listThreads(), refetchInterval: 60_000 });
  const open = rideId !== undefined && threadUserId !== undefined;

  return (
    <PageContainer wide className="pb-2 lg:pb-6">
      <div className="mb-4 hidden items-end justify-between lg:flex">
        <div>
          <h1 className="font-display text-[1.75rem] font-extrabold tracking-tight">Messages</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">Private conversations with your drivers and passengers, one per ride.</p>
        </div>
      </div>
      <Card className="grid h-[calc(100dvh-12.5rem)] overflow-hidden lg:h-[calc(100dvh-11rem)] lg:grid-cols-[340px_minmax(0,1fr)]">
        <section aria-label="Conversations" className={cn('flex min-h-0 flex-col border-r', open && 'hidden lg:flex')}>
          <h1 className="border-b px-4 py-3.5 font-display text-lg font-bold lg:hidden">Messages</h1>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {threads.isPending && <div className="p-3"><ListRowsSkeleton rows={4} /></div>}
            {threads.isError && <ErrorState compact onRetry={() => void threads.refetch()} />}
            {threads.data && threads.data.length === 0 && (
              <EmptyState
                compact
                icon={MessagesSquare}
                title="No conversations yet"
                description="Message a driver from any ride page, or wait for a passenger to say hello."
              />
            )}
            <ul>
              {threads.data?.map((thread) => {
                const active = thread.rideId === rideId && thread.threadUserId === threadUserId;
                const last = thread.lastMessage;
                return (
                  <li key={`${thread.rideId}:${thread.threadUserId}`}>
                    <Link
                      to={`/messages/${thread.rideId}/${thread.threadUserId}`}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-start gap-3 border-b px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        active && 'bg-brand-50/60',
                      )}
                    >
                      <UserAvatar name={thread.counterpart.fullName} src={thread.counterpart.avatarUrl} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={cn('truncate text-sm', thread.unread > 0 ? 'font-bold' : 'font-semibold')}>{thread.counterpart.fullName}</span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{last ? timeAgo(last.createdAt) : ''}</span>
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {thread.ride.originName.replace(/ (Metro|Railway) Station| X Roads/, '')} → {thread.ride.destinationName} · {formatDateLabel(thread.ride.departAt)}, {formatTime(thread.ride.departAt)}
                        </span>
                        <span className="mt-1 flex items-center justify-between gap-2">
                          <span className={cn('truncate text-[13px]', thread.unread > 0 ? 'font-medium text-ink-900' : 'text-ink-500')}>
                            {last ? `${last.senderId === profile.id ? 'You: ' : ''}${last.body}` : 'No messages yet'}
                          </span>
                          {thread.unread > 0 && (
                            <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-saffron-400 px-1.5 text-[11px] font-bold leading-5 text-ink-900" aria-label={`${thread.unread} unread`}>
                              {thread.unread}
                            </span>
                          )}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <section aria-label="Conversation" className={cn('min-h-0', !open && 'hidden lg:block')}>
          {open ? (
            <ChatThread key={`${rideId}:${threadUserId}`} rideId={rideId} threadUserId={threadUserId} />
          ) : (
            <div className="flex h-full items-center justify-center">
              <EmptyState icon={MessagesSquare} title="Pick a conversation" description="Choose a ride conversation on the left to read and reply." />
            </div>
          )}
        </section>
      </Card>
    </PageContainer>
  );
}
