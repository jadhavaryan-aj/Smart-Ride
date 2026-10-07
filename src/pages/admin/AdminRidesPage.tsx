import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useApi } from '@/app/providers';
import { PassengerStatusBadge, StatusBadge } from '@/components/common/badges';
import { RouteTimeline } from '@/components/rides/RouteTimeline';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/form-controls';
import { Card, UserAvatar } from '@/components/ui/primitives';
import { ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { DataTable, FilterBar, Pager } from '@/features/admin/shared';
import { qk } from '@/hooks/queryKeys';
import { useDebouncedValue, useDocumentTitle } from '@/hooks/utility';
import { STATUS_LABEL } from '@/lib/rides';
import { formatDateLabel, formatTime } from '@/lib/time';
import type { RideStatus } from '@/types/domain';
import { RIDE_LIFECYCLE } from '@/types/domain';

const PAGE_SIZE = 10;
const ALL = 'all';

function RideSheet({ rideId, onClose }: { rideId: string | null; onClose: () => void }) {
  const api = useApi();
  const detail = useQuery({ queryKey: qk.ride(rideId ?? ''), queryFn: () => api.rides.getDetail(rideId!), enabled: rideId !== null });
  const ride = detail.data?.ride;
  return (
    <Sheet open={rideId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="sm:max-w-xl">
        <SheetTitle>Ride details</SheetTitle>
        <SheetDescription className="sr-only">Route, driver and passengers for this ride.</SheetDescription>
        {detail.isPending && <div className="mt-6"><ListRowsSkeleton rows={3} /></div>}
        {detail.isError && <ErrorState compact onRetry={() => void detail.refetch()} />}
        {ride && detail.data && (
          <div className="mt-5 space-y-6">
            <div>
              <StatusBadge status={ride.status} />
              <p className="mt-2 font-display text-xl font-bold leading-tight">
                {ride.origin.name} → {ride.destination.name}
              </p>
              <p className="text-sm text-muted-foreground">
                {formatDateLabel(ride.departAt)} · {formatTime(ride.departAt)} · {ride.distanceKm} km · {ride.vehicleLabel}
              </p>
            </div>
            <section>
              <h3 className="mb-2 font-display text-sm font-bold">Driver</h3>
              <div className="flex items-center gap-3 rounded-xl border p-3">
                <UserAvatar name={ride.driver.fullName} size="md" />
                <div>
                  <p className="font-semibold">{ride.driver.fullName}</p>
                  <p className="text-xs text-muted-foreground">
                    {ride.driver.ridesCompleted} rides · {ride.driver.ratingCount ? `${ride.driver.ratingAvg.toFixed(1)}★` : 'new driver'}
                  </p>
                </div>
              </div>
            </section>
            <section>
              <h3 className="mb-2 font-display text-sm font-bold">Stops</h3>
              <RouteTimeline stops={ride.stops} departAt={ride.departAt} />
            </section>
            <section>
              <h3 className="mb-2 font-display text-sm font-bold">
                Passengers ({detail.data.passengers.length}/{ride.seatsTotal} seats)
              </h3>
              {detail.data.passengers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No confirmed passengers.</p>
              ) : (
                <ul className="divide-y rounded-xl border">
                  {detail.data.passengers.map((passenger) => (
                    <li key={passenger.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar name={passenger.profile.fullName} size="xs" />
                        <span className="truncate font-semibold">{passenger.profile.fullName}</span>
                        <span className="hidden truncate text-xs text-muted-foreground sm:inline">boards at {passenger.pickup.name}</span>
                      </span>
                      <PassengerStatusBadge status={passenger.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function AdminRidesPage() {
  useDocumentTitle('Admin · Rides');
  const api = useApi();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const debounced = useDebouncedValue(search, 300);
  useEffect(() => setPage(1), [debounced, status]);

  const query = useQuery({
    queryKey: [...qk.admin.rides, { debounced, status, page }],
    queryFn: () => api.admin.listRides({ page, pageSize: PAGE_SIZE, query: debounced || undefined, status: status === ALL ? undefined : (status as RideStatus) }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <FilterBar search={search} onSearch={setSearch} placeholder="Search route or driver">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-10 w-full sm:w-44" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Status: all</SelectItem>
            {RIDE_LIFECYCLE.concat(['cancelled']).map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterBar>
      <Card className="overflow-hidden">
        {query.isPending && <ListRowsSkeleton rows={6} />}
        {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
        {query.data && (
          <>
            <DataTable caption="Rides" headers={[{ label: 'Route' }, { label: 'Driver' }, { label: 'Departure' }, { label: 'Status' }, { label: 'Seats', className: 'text-right' }, { label: 'Requests', className: 'text-right' }]}>
              {query.data.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-muted-foreground">
                    No rides match these filters.
                  </td>
                </tr>
              )}
              {query.data.items.map(({ ride, passengerCount, pendingRequests }) => (
                <tr key={ride.id} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => setSelected(ride.id)}>
                  <td className="px-4 py-3">
                    <button type="button" className="text-left font-semibold focus-visible:outline-none focus-visible:underline" onClick={() => setSelected(ride.id)}>
                      {ride.origin.name} → {ride.destination.name}
                    </button>
                  </td>
                  <td className="px-4 py-3">{ride.driver.fullName}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {formatDateLabel(ride.departAt)}, {formatTime(ride.departAt)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={ride.status} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {passengerCount}/{ride.seatsTotal}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{pendingRequests}</td>
                </tr>
              ))}
            </DataTable>
            <Pager page={page} pageSize={PAGE_SIZE} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <RideSheet rideId={selected} onClose={() => setSelected(null)} />
    </>
  );
}
