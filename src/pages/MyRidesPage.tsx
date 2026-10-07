import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { Ban, CalendarClock, CheckCircle2, Radio } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { PageContainer, PageHeader } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { EmptyState, ErrorState, RideListSkeleton } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MyRideRow } from '@/features/my-rides/MyRideRow';
import { RequestRow } from '@/features/requests/RequestRow';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import type { MyRideTab } from '@/types/domain';

const PAGE_SIZE = 8;

const TABS: Array<{ id: MyRideTab; label: string }> = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

const EMPTY: Record<MyRideTab, { icon: typeof CalendarClock; title: string; description: string; cta: boolean }> = {
  upcoming: { icon: CalendarClock, title: 'Your next shared ride will appear here', description: 'Find a ride going your way, or offer a seat on your own commute.', cta: true },
  active: { icon: Radio, title: 'No rides in progress', description: 'When a ride you’re on starts, you can track it live from here.', cta: false },
  completed: { icon: CheckCircle2, title: 'No completed rides yet', description: 'Finished rides, with who you travelled with and your ratings, will be listed here.', cta: false },
  cancelled: { icon: Ban, title: 'Nothing cancelled', description: 'Rides that were cancelled or declined show up here.', cta: false },
};

function TabPanel({ tab }: { tab: MyRideTab }) {
  const api = useApi();
  const { data, isPending, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: qk.myRides(tab),
    initialPageParam: 1,
    queryFn: ({ pageParam }) => api.rides.listMine({ tab, page: pageParam, pageSize: PAGE_SIZE }),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
  const incoming = useQuery({ queryKey: qk.incomingRequests, queryFn: () => api.requests.listIncoming(), enabled: tab === 'upcoming' });

  if (isPending) return <RideListSkeleton count={3} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  const items = data.pages.flatMap((page) => page.items);
  const empty = EMPTY[tab];
  const requests = tab === 'upcoming' ? (incoming.data ?? []) : [];

  return (
    <div className="space-y-6">
      {requests.length > 0 && (
        <section aria-labelledby="my-requests" className="rounded-2xl border border-saffron-200 bg-saffron-50/40 p-4 sm:p-5">
          <h2 id="my-requests" className="mb-3 font-display text-base font-bold">
            Passenger requests <span className="ml-1 rounded-full bg-saffron-400 px-2 py-0.5 text-xs font-bold">{requests.length}</span>
          </h2>
          <div className="space-y-3">
            {requests.map((request) => (
              <RequestRow key={request.id} request={request} />
            ))}
          </div>
        </section>
      )}

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={empty.icon}
            title={empty.title}
            description={empty.description}
            action={
              empty.cta ? (
                <>
                  <Button asChild>
                    <Link to="/find-ride">Find a ride</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to="/offer-ride">Offer a ride</Link>
                  </Button>
                </>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <MyRideRow key={item.ride.id} item={item} />
          ))}
          {hasNextPage && (
            <div className="flex justify-center pt-2">
              <Button variant="outline" onClick={() => void fetchNextPage()} loading={isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function MyRidesPage() {
  useDocumentTitle('My rides');
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = (TABS.some((t) => t.id === requested) ? requested : 'upcoming') as MyRideTab;

  const counts = useQueries({
    queries: TABS.map((t) => ({
      queryKey: [...qk.myRides(t.id), 'count'],
      queryFn: () => api.rides.listMine({ tab: t.id, page: 1, pageSize: 1 }),
      staleTime: 15_000,
    })),
  });

  return (
    <PageContainer>
      <PageHeader
        title="My rides"
        description="Everything you’ve offered, joined or requested — with status, and who’s on board."
        actions={
          <>
            <Button asChild>
              <Link to="/offer-ride">Offer a ride</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/find-ride">Find a ride</Link>
            </Button>
          </>
        }
      />
      <Tabs value={tab} onValueChange={(value) => setParams({ tab: value }, { replace: true })}>
        <TabsList aria-label="Ride history">
          {TABS.map((t, index) => {
            const total = counts[index]?.data?.total;
            return (
              <TabsTrigger key={t.id} value={t.id}>
                {t.label}
                {total !== undefined && total > 0 && (
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-ink-600">{total}</span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
        {TABS.map((t) => (
          <TabsContent key={t.id} value={t.id}>
            <TabPanel tab={t.id} />
          </TabsContent>
        ))}
      </Tabs>
    </PageContainer>
  );
}
