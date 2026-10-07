import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApi, useAuth } from '@/app/providers';
import { NotificationItem } from '@/components/common/NotificationItem';
import { PageContainer, PageHeader, Segmented } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';
import { formatDateLabel, isSameLocalDay } from '@/lib/time';
import type { AppNotification } from '@/types/domain';

type Filter = 'all' | 'unread';
const PAGE_SIZE = 12;

export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const api = useApi();
  const { isAdmin } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');

  const query = useInfiniteQuery({
    queryKey: [...qk.notifications, filter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.notifications.list({ page: pageParam, pageSize: PAGE_SIZE, unreadOnly: filter === 'unread' }),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: qk.notifications });
    await queryClient.invalidateQueries({ queryKey: qk.unreadNotifications });
  };

  const markAll = useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onSuccess: refresh,
    onError: (error) => toast.error('Couldn’t mark as read', toUserMessage(error)),
  });
  const markOne = useMutation({ mutationFn: (id: string) => api.notifications.markRead(id), onSuccess: refresh });

  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const unread = items.filter((item) => item.readAt === null).length;

  const groups = useMemo(() => {
    const now = new Date();
    const today: AppNotification[] = [];
    const earlier: AppNotification[] = [];
    for (const item of items) (isSameLocalDay(item.createdAt, now) ? today : earlier).push(item);
    return [
      { title: 'Today', items: today },
      { title: 'Earlier', items: earlier },
    ].filter((group) => group.items.length > 0);
  }, [items]);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader
        title="Notifications"
        description="Requests, confirmations, messages and reminders — updated live."
        actions={
          <Button variant="outline" onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={unread === 0 && filter === 'all' && items.every((i) => i.readAt !== null)}>
            <CheckCheck /> Mark all as read
          </Button>
        }
      />
      <div className="mb-4">
        <Segmented
          ariaLabel="Filter notifications"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'unread', label: 'Unread' },
          ]}
        />
      </div>

      {query.isPending && <ListRowsSkeleton rows={5} />}
      {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
      {query.data && items.length === 0 && (
        <Card>
          <EmptyState icon={BellRing} title="You’re all caught up." description={filter === 'unread' ? 'Nothing unread right now.' : 'New activity on your rides will show up here.'} />
        </Card>
      )}

      <div className="space-y-6">
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.14em] text-ink-400">{group.title === 'Earlier' && items.length > 0 ? `Earlier · from ${formatDateLabel(group.items[group.items.length - 1]!.createdAt)}` : group.title}</h2>
            <Card className="divide-y overflow-hidden p-1.5">
              {group.items.map((notification) => (
                <NotificationItem key={notification.id} notification={notification} isAdmin={isAdmin} onOpen={(n) => n.readAt === null && markOne.mutate(n.id)} />
              ))}
            </Card>
          </section>
        ))}
      </div>

      {query.hasNextPage && (
        <div className="mt-6 flex justify-center">
          <Button variant="outline" onClick={() => void query.fetchNextPage()} loading={query.isFetchingNextPage}>
            Load more
          </Button>
        </div>
      )}
    </PageContainer>
  );
}
