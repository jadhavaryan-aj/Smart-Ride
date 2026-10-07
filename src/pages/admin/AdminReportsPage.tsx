import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, ClipboardCheck, Eye, Flag, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { ReportStatusBadge } from '@/components/common/badges';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { Badge, Card, UserAvatar } from '@/components/ui/primitives';
import { EmptyState, ErrorState, ListRowsSkeleton } from '@/components/ui/states';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { Pager } from '@/features/admin/shared';
import { REPORT_CATEGORIES } from '@/features/safety/ReportDialog';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { toUserMessage } from '@/lib/errors';
import { formatDateTime, timeAgo } from '@/lib/time';
import type { ReportView } from '@/types/domain';

const PAGE_SIZE = 6;
type Tab = 'active' | 'resolved' | 'dismissed';

function ResolveDialog({ report, mode, onClose }: { report: ReportView | null; mode: 'resolved' | 'dismissed' | null; onClose: () => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const resolve = useMutation({
    mutationFn: () => api.admin.resolveReport(report!.id, { status: mode!, note: note.trim() }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.admin.reports });
      await queryClient.invalidateQueries({ queryKey: qk.admin.analytics });
      toast.success(mode === 'resolved' ? 'Report resolved' : 'Report dismissed', 'The reporter has been notified.');
      setNote('');
      onClose();
    },
  });
  return (
    <Dialog open={report !== null && mode !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === 'resolved' ? 'Resolve report' : 'Dismiss report'}</DialogTitle>
          <DialogDescription>Add a resolution note. It’s kept in the audit trail and is not shown to the reported member.</DialogDescription>
        </DialogHeader>
        {resolve.isError && <Callout tone="error" className="mb-3">{toUserMessage(resolve.error)}</Callout>}
        <label htmlFor="resolution-note" className="mb-1.5 block text-[13px] font-medium">
          Resolution note
        </label>
        <Textarea id="resolution-note" rows={4} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="What did you check, and what was the outcome?" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={resolve.isPending} disabled={note.trim().length < 3} onClick={() => resolve.mutate()}>
            {mode === 'resolved' ? 'Mark resolved' : 'Dismiss report'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReportCard({ report, onResolve }: { report: ReportView; onResolve: (report: ReportView, mode: 'resolved' | 'dismissed') => void }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const start = useMutation({
    mutationFn: () => api.admin.resolveReport(report.id, { status: 'reviewing' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: qk.admin.reports });
      toast.success('Marked as under review');
    },
    onError: (error) => toast.error('Couldn’t update the report', toUserMessage(error)),
  });
  const closed = report.status === 'resolved' || report.status === 'dismissed';

  return (
    <Card className="p-5" aria-label={`${REPORT_CATEGORIES[report.category]} report`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="neutral">{REPORT_CATEGORIES[report.category]}</Badge>
            <ReportStatusBadge status={report.status} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground" title={formatDateTime(report.createdAt)}>
            Filed {timeAgo(report.createdAt)}
          </p>
        </div>
      </div>
      <p className="mt-3 rounded-xl bg-muted/60 p-3.5 text-sm leading-relaxed text-ink-800">{report.details}</p>

      <div className="mt-4 grid gap-3 text-[13px] sm:grid-cols-2">
        <div className="flex items-center gap-2.5">
          <UserAvatar name={report.reporter.fullName} size="sm" />
          <span>
            <span className="block text-xs text-muted-foreground">Reported by</span>
            <span className="font-semibold">{report.reporter.fullName}</span>
          </span>
        </div>
        {report.target && (
          <div className="flex items-center gap-2.5">
            <UserAvatar name={report.target.fullName} size="sm" />
            <span>
              <span className="block text-xs text-muted-foreground">Reported member</span>
              <Link to={`/u/${report.target.id}`} className="font-semibold hover:underline">
                {report.target.fullName}
              </Link>
            </span>
          </div>
        )}
      </div>
      {report.ride && (
        <p className="mt-3 text-[13px] text-ink-600">
          Ride: <Link to={`/rides/${report.ride.id}`} className="font-semibold text-ink-900 hover:underline">{report.ride.originName} → {report.ride.destinationName}</Link> · {formatDateTime(report.ride.departAt)}
        </p>
      )}
      {report.resolutionNote && (
        <p className="mt-3 rounded-xl border-l-2 border-brand-400 bg-brand-50/50 px-3.5 py-2.5 text-[13px] leading-relaxed">
          <span className="font-semibold">Resolution:</span> {report.resolutionNote}
        </p>
      )}

      {!closed && (
        <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
          {report.status === 'open' && (
            <Button size="sm" variant="outline" loading={start.isPending} onClick={() => start.mutate()}>
              <Eye /> Start review
            </Button>
          )}
          <Button size="sm" onClick={() => onResolve(report, 'resolved')}>
            <CheckCircle2 /> Resolve
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onResolve(report, 'dismissed')}>
            <XCircle /> Dismiss
          </Button>
          {report.target && (
            <Button asChild size="sm" variant="destructive-outline" className="sm:ml-auto">
              <Link to={`/admin/users`} state={{ focus: report.target.id }}>
                <Ban /> Review member
              </Link>
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

export default function AdminReportsPage() {
  useDocumentTitle('Admin · Reports');
  const api = useApi();
  const [tab, setTab] = useState<Tab>('active');
  const [page, setPage] = useState(1);
  const [resolving, setResolving] = useState<{ report: ReportView; mode: 'resolved' | 'dismissed' } | null>(null);

  const query = useQuery({
    queryKey: [...qk.admin.reports, { tab, page }],
    queryFn: () => api.admin.listReports({ page, pageSize: PAGE_SIZE, status: tab }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value as Tab);
          setPage(1);
        }}
      >
        <TabsList aria-label="Report status">
          <TabsTrigger value="active">Open &amp; under review</TabsTrigger>
          <TabsTrigger value="resolved">Resolved</TabsTrigger>
          <TabsTrigger value="dismissed">Dismissed</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="mt-5 space-y-4">
        {query.isPending && <ListRowsSkeleton rows={3} />}
        {query.isError && <ErrorState onRetry={() => void query.refetch()} />}
        {query.data && query.data.items.length === 0 && (
          <Card>
            <EmptyState icon={tab === 'active' ? ClipboardCheck : Flag} title={tab === 'active' ? 'No open reports' : `No ${tab} reports`} description={tab === 'active' ? 'Nothing needs your attention right now.' : 'Reports will appear here once they are closed.'} />
          </Card>
        )}
        {query.data?.items.map((report) => (
          <ReportCard key={report.id} report={report} onResolve={(r, mode) => setResolving({ report: r, mode })} />
        ))}
        {query.data && query.data.total > PAGE_SIZE && (
          <Card>
            <Pager page={page} pageSize={PAGE_SIZE} total={query.data.total} onPage={setPage} />
          </Card>
        )}
      </div>

      <ResolveDialog report={resolving?.report ?? null} mode={resolving?.mode ?? null} onClose={() => setResolving(null)} />
    </>
  );
}
