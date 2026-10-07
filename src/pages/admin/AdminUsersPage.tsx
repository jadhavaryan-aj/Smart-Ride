import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Ban, Flag, ShieldX, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { ReportStatusBadge, StatusBadge, VerificationStatusBadge } from '@/components/common/badges';
import { Callout } from '@/components/common/form-bits';
import { Stars } from '@/components/common/rating';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@/components/ui/form-controls';
import { Badge, Card, UserAvatar } from '@/components/ui/primitives';
import { ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { DataTable, FilterBar, Pager } from '@/features/admin/shared';
import { REPORT_CATEGORIES } from '@/features/safety/ReportDialog';
import { qk } from '@/hooks/queryKeys';
import { useDebouncedValue, useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';
import { formatDateTime, formatShortDate } from '@/lib/time';
import type { AdminUserRow, Role, VerificationStatus } from '@/types/domain';
import { formatRating, titleCase } from '@/utils/format';

const PAGE_SIZE = 10;
const ALL = 'all';

function useAdminUserActions(userId: string) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: qk.admin.users });
    await queryClient.invalidateQueries({ queryKey: qk.admin.user(userId) });
    await queryClient.invalidateQueries({ queryKey: qk.admin.analytics });
    await queryClient.invalidateQueries({ queryKey: qk.admin.rides });
  };
  const setVerification = useMutation({
    mutationFn: ({ status, reason }: { status: VerificationStatus; reason?: string }) => api.admin.setVerification(userId, status, reason),
    onSuccess: async (_d, v) => {
      await refresh();
      toast.success(v.status === 'verified' ? 'Member verified' : 'Verification updated', 'They’ve been notified.');
    },
  });
  const setAccount = useMutation({
    mutationFn: ({ status, reason }: { status: 'active' | 'suspended'; reason?: string }) => api.admin.setAccountStatus(userId, status, reason),
    onSuccess: async (_d, v) => {
      await refresh();
      toast.success(v.status === 'suspended' ? 'Account suspended' : 'Account reinstated', v.status === 'suspended' ? 'Their upcoming rides were cancelled and passengers notified.' : undefined);
    },
  });
  return { setVerification, setAccount };
}

function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  required,
  destructive,
  onConfirm,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  required?: boolean;
  destructive?: boolean;
  onConfirm: (reason: string) => void;
  pending: boolean;
  error?: string;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && <Callout tone="error" className="mb-3">{error}</Callout>}
        <label htmlFor="reason-text" className="mb-1.5 block text-[13px] font-medium">
          Reason {!required && <span className="font-normal text-ink-400">(optional)</span>}
        </label>
        <Textarea id="reason-text" rows={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant={destructive ? 'destructive' : 'default'} loading={pending} disabled={required && reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UserDetailSheet({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const api = useApi();
  const [dialog, setDialog] = useState<'reject' | 'suspend' | null>(null);
  const detail = useQuery({ queryKey: qk.admin.user(userId ?? ''), queryFn: () => api.admin.getUserDetail(userId!), enabled: userId !== null });
  const { setVerification, setAccount } = useAdminUserActions(userId ?? '');
  const user = detail.data?.user;

  return (
    <Sheet open={userId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="sm:max-w-xl">
        <SheetTitle>Member details</SheetTitle>
        <SheetDescription className="sr-only">Verification, account status, rides and reports for this member.</SheetDescription>
        {detail.isPending && <div className="mt-6"><ListRowsSkeleton rows={3} /></div>}
        {detail.isError && <ErrorState compact onRetry={() => void detail.refetch()} />}
        {user && detail.data && (
          <div className="mt-5 space-y-6">
            <div className="flex items-start gap-4">
              <UserAvatar name={user.fullName} size="lg" />
              <div className="min-w-0">
                <p className="font-display text-xl font-bold leading-tight">{user.fullName}</p>
                <p className="truncate text-sm text-muted-foreground">{user.email}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge variant="neutral">{titleCase(user.role)}</Badge>
                  <VerificationStatusBadge status={user.verificationStatus} />
                  <Badge variant={user.accountStatus === 'active' ? 'success' : 'danger'}>{titleCase(user.accountStatus)}</Badge>
                  {user.isDemo && <Badge variant="outline">Demo</Badge>}
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Department</dt>
                <dd className="font-semibold">{user.department ?? '—'}{user.year ? ` · Year ${user.year}` : ''}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Phone</dt>
                <dd className="font-semibold">{user.phone ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Rating</dt>
                <dd className="font-semibold">{user.ratingCount ? `${formatRating(user.ratingAvg)} (${user.ratingCount})` : 'No ratings'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Member since</dt>
                <dd className="font-semibold">{formatShortDate(user.memberSince)}</dd>
              </div>
            </dl>

            {detail.data.verification && (
              <section aria-labelledby="verification-heading" className="rounded-xl border p-4">
                <h3 id="verification-heading" className="font-display text-sm font-bold">Campus verification</h3>
                <dl className="mt-2 grid grid-cols-2 gap-2 text-[13px]">
                  <dt className="text-muted-foreground">Method</dt>
                  <dd className="font-medium">{titleCase(detail.data.verification.method)}</dd>
                  <dt className="text-muted-foreground">Email domain</dt>
                  <dd className="font-medium">{detail.data.verification.emailDomain || '—'}{detail.data.verification.isCampusEmail ? ' ✓' : ''}</dd>
                  {detail.data.verification.studentIdRef && (
                    <>
                      <dt className="text-muted-foreground">ID reference</dt>
                      <dd className="font-mono font-medium">{detail.data.verification.studentIdRef}</dd>
                    </>
                  )}
                  {detail.data.verification.note && (
                    <>
                      <dt className="text-muted-foreground">Note</dt>
                      <dd>{detail.data.verification.note}</dd>
                    </>
                  )}
                  {detail.data.verification.rejectionReason && (
                    <>
                      <dt className="text-muted-foreground">Rejection reason</dt>
                      <dd>{detail.data.verification.rejectionReason}</dd>
                    </>
                  )}
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  {user.verificationStatus !== 'verified' && (
                    <Button size="sm" loading={setVerification.isPending && setVerification.variables?.status === 'verified'} onClick={() => setVerification.mutate({ status: 'verified' })}>
                      <UserCheck /> Verify
                    </Button>
                  )}
                  {user.verificationStatus !== 'rejected' && (
                    <Button size="sm" variant="destructive-outline" onClick={() => setDialog('reject')}>
                      <ShieldX /> Reject
                    </Button>
                  )}
                </div>
              </section>
            )}

            {user.role !== 'admin' && (
              <div>
                {user.accountStatus === 'active' ? (
                  <Button variant="destructive-outline" onClick={() => setDialog('suspend')}>
                    <Ban /> Suspend account
                  </Button>
                ) : (
                  <Button variant="outline" loading={setAccount.isPending} onClick={() => setAccount.mutate({ status: 'active' })}>
                    <BadgeCheck /> Reinstate account
                  </Button>
                )}
              </div>
            )}

            <section aria-labelledby="history-heading">
              <h3 id="history-heading" className="mb-2 font-display text-sm font-bold">Ride history</h3>
              {detail.data.rides.length === 0 ? (
                <p className="text-sm text-muted-foreground">No rides yet.</p>
              ) : (
                <ul className="divide-y rounded-xl border">
                  {detail.data.rides.slice(0, 8).map((ride) => (
                    <li key={`${ride.rideId}-${ride.role}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{ride.originName} → {ride.destinationName}</span>
                        <span className="text-xs text-muted-foreground">{titleCase(ride.role)} · {formatDateTime(ride.departAt)}</span>
                      </span>
                      <StatusBadge status={ride.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="reports-heading">
              <h3 id="reports-heading" className="mb-2 flex items-center gap-2 font-display text-sm font-bold">
                <Flag className="size-4 text-ink-400" aria-hidden="true" /> Reports
              </h3>
              {detail.data.reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reports involving this member.</p>
              ) : (
                <ul className="space-y-2">
                  {detail.data.reports.map((report) => (
                    <li key={report.id} className="rounded-xl border p-3 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{REPORT_CATEGORIES[report.category]}</span>
                        <ReportStatusBadge status={report.status} />
                      </div>
                      <p className="mt-1 text-ink-600">{report.details}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {report.targetUserId === user.id ? 'Reported by' : 'Filed against'} {report.targetUserId === user.id ? report.reporter.fullName : (report.target?.fullName ?? 'a member')} · {formatShortDate(report.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <ReasonDialog
              open={dialog === 'reject'}
              onOpenChange={(open) => !open && setDialog(null)}
              title="Reject verification"
              description="Tell the member what to fix. They’ll see this reason and can resubmit."
              confirmLabel="Reject verification"
              required
              destructive
              pending={setVerification.isPending}
              error={setVerification.isError ? toUserMessage(setVerification.error) : undefined}
              onConfirm={(reason) => setVerification.mutate({ status: 'rejected', reason }, { onSuccess: () => setDialog(null) })}
            />
            <ReasonDialog
              open={dialog === 'suspend'}
              onOpenChange={(open) => !open && setDialog(null)}
              title="Suspend this account?"
              description="They won’t be able to use SmartRide. Their upcoming rides are cancelled and passengers are notified."
              confirmLabel="Suspend account"
              destructive
              pending={setAccount.isPending}
              error={setAccount.isError ? toUserMessage(setAccount.error) : undefined}
              onConfirm={(reason) => setAccount.mutate({ status: 'suspended', reason: reason || undefined }, { onSuccess: () => setDialog(null) })}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function AdminUsersPage() {
  useDocumentTitle('Admin · Users');
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [role, setRole] = useState<string>(ALL);
  const [verification, setVerification] = useState<string>(params.get('verification') ?? ALL);
  const [account, setAccount] = useState<string>(ALL);
  const focusFromState = (useLocation().state as { focus?: string } | null)?.focus ?? null;
  const [selected, setSelected] = useState<string | null>(focusFromState);
  const debounced = useDebouncedValue(search, 300);

  useEffect(() => setPage(1), [debounced, role, verification, account]);
  useEffect(() => {
    if (params.has('verification')) setParams({}, { replace: true });
  }, [params, setParams]);

  const query = useQuery({
    queryKey: [...qk.admin.users, { debounced, role, verification, account, page }],
    queryFn: () =>
      api.admin.listUsers({
        page,
        pageSize: PAGE_SIZE,
        query: debounced || undefined,
        role: role === ALL ? undefined : (role as Role),
        verification: verification === ALL ? undefined : (verification as VerificationStatus),
        account: account === ALL ? undefined : (account as 'active' | 'suspended'),
      }),
    placeholderData: keepPreviousData,
  });

  const filter = (value: string, onChange: (v: string) => void, label: string, options: Array<[string, string]>) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-10 w-full sm:w-40" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}: all</SelectItem>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <>
      <FilterBar search={search} onSearch={setSearch} placeholder="Search name, email or department">
        {filter(role, setRole, 'Role', [['student', 'Student'], ['faculty', 'Faculty'], ['staff', 'Staff'], ['admin', 'Admin']])}
        {filter(verification, setVerification, 'Verification', [['pending', 'Pending'], ['verified', 'Verified'], ['rejected', 'Rejected']])}
        {filter(account, setAccount, 'Account', [['active', 'Active'], ['suspended', 'Suspended']])}
      </FilterBar>

      <Card className="overflow-hidden">
        {query.isPending && <ListRowsSkeleton rows={6} />}
        {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
        {query.data && (
          <>
            <DataTable
              caption="Members"
              headers={[{ label: 'Member' }, { label: 'Role' }, { label: 'Verification' }, { label: 'Account' }, { label: 'Rating' }, { label: 'Rides', className: 'text-right' }, { label: 'Reports', className: 'text-right' }, { label: 'Joined' }]}
            >
              {query.data.items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground">
                    No members match these filters.
                  </td>
                </tr>
              )}
              {query.data.items.map((user: AdminUserRow) => (
                <tr key={user.id} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => setSelected(user.id)}>
                  <td className="px-4 py-3">
                    <button type="button" className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:underline" onClick={() => setSelected(user.id)}>
                      <UserAvatar name={user.fullName} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{user.fullName}</span>
                        <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-4 py-3 capitalize">{user.role}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <VerificationStatusBadge status={user.verificationStatus} />
                      {user.reviewRequested && user.verificationStatus === 'pending' && <Badge variant="saffron">ID review</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={user.accountStatus === 'active' ? 'success' : 'danger'}>{titleCase(user.accountStatus)}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    {user.ratingCount ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Stars value={user.ratingAvg} size="xs" /> <span className="tabular-nums">{formatRating(user.ratingAvg)}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{user.ridesCompleted}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{user.openReports > 0 ? <span className="font-bold text-red-700">{user.openReports}</span> : '0'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatShortDate(user.memberSince)}</td>
                </tr>
              ))}
            </DataTable>
            <Pager page={page} pageSize={PAGE_SIZE} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <UserDetailSheet userId={selected} onClose={() => setSelected(null)} />
    </>
  );
}
